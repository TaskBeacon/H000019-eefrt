import {
  BlockUnit,
  StimBank,
  SubInfo,
  TaskSettings,
  TrialBuilder,
  count_down,
  mountTaskApp,
  next_trial_id,
  parsePsyflowConfig,
  reset_trial_counter,
  type CompiledTrial,
  type Resolvable,
  type RuntimeView,
  type StimRef,
  type StimSpec,
  type TrialSnapshot
} from "psyflow-web";

import configText from "./config/config.yaml?raw";
import { run_trial } from "./src/run_trial";
import {
  build_eefrt_offer_conditions,
  summarizeBlock,
  summarizeOverall,
  type ConditionGenerationConfig
} from "./src/utils";

const instructionVoiceAsset = new URL("./assets/instruction_text_voice.mp3", import.meta.url).href;

function buildWaitTrial(
  meta: { trial_id: string; condition: string; trial_index: number },
  blockId: string | null,
  unitLabel: string,
  stimInputs: Array<Resolvable<StimRef | StimSpec | null>>
): CompiledTrial {
  const trial = new TrialBuilder({
    trial_id: meta.trial_id,
    block_id: blockId,
    trial_index: meta.trial_index,
    condition: meta.condition
  });
  trial.unit(unitLabel).addStim(...stimInputs).waitAndContinue();
  return trial.excludeFromReduced().build();
}

export async function run(root: HTMLElement): Promise<void> {
  const parsed = parsePsyflowConfig(configText, import.meta.url);
  const settings = TaskSettings.from_dict(parsed.task_config);
  const subInfo = new SubInfo(parsed.subform_config);
  const stimBank = new StimBank(parsed.stim_config);
  const conditionGenerationConfig = (parsed.raw.condition_generation ??
    {}) as ConditionGenerationConfig;

  settings.triggers = parsed.trigger_config;

  if (settings.voice_enabled) {
    stimBank.convert_to_voice("instruction_text", {
      voice: String(settings.voice_name ?? "zh-CN-YunyangNeural"),
      rate: 1,
      assetFiles: {
        instruction_text: instructionVoiceAsset
      },
      fallbackToSpeech: false
    });
  }

  const dispose = attachProgress(root);
  try {
    await mountTaskApp({
    root,
    task_id: "H000019-eefrt",
    task_name: "EEfRT Task",
    task_description: "选择低努力或高努力方案，按空格键达到目标后，按本轮概率抽取奖励。",
    settings,
    subInfo,
    stimBank,
    buildTrials: subject => buildTrials(subject, settings, stimBank, conditionGenerationConfig)
    });
  } finally {
    dispose();
  }
}

export function buildTrials(
  subject: Record<string, string | number>, base: TaskSettings,
  stimBank: StimBank, conditionGenerationConfig: ConditionGenerationConfig
): CompiledTrial[] {
  const demo = subject.preview_mode === "demo";
  const settings = TaskSettings.from_dict({
    ...base, ...(demo ? base.demo_settings as object : {}), block_seed: []
  });
  settings.add_subinfo({subject_id: subject.subject_id});
  const expected = demo ? [3,3,5,2,3] : [48,30,100,7,21];
  if ([settings.total_trials,settings.easy_required_presses,settings.hard_required_presses,
       settings.easy_time_limit_s,settings.hard_time_limit_s].some((v,i)=>v!==expected[i]) ||
       settings.total_blocks!==1 || settings.effort_key!=="space" || String(settings.choice_keys)!=="f,j") {
    throw new Error("Invalid EEfRT profile");
  }
  reset_trial_counter();
  const compiledTrials: CompiledTrial[] = [];
  const trialPerBlock = Math.max(
    1,
    Number(settings.trials_per_block ?? settings.trial_per_block ?? 1)
  );
  const conditionLabels =
    Array.isArray(settings.conditions) && settings.conditions.length > 0
      ? settings.conditions.map(String)
      : ["offer"];

  const instructionInputs: Array<Resolvable<StimRef | StimSpec | null>> = [stimBank.get(demo ? "demo_instruction" : "instruction_text")];
  if (!demo && settings.voice_enabled) {
    instructionInputs.push(stimBank.get("instruction_text_voice"));
  }
  compiledTrials.push(
    buildWaitTrial(
      { trial_id: "instruction", condition: "instruction", trial_index: -1 },
      null,
      "instruction_text",
      instructionInputs
    )
  );

  const totalBlocks = Math.max(1, Number(settings.total_blocks ?? 1));
  for (let blockIndex = 0; blockIndex < totalBlocks; blockIndex += 1) {
    const blockId = `block_${blockIndex}`;
    compiledTrials.push(
      ...count_down({
        seconds: demo ? 1 : 3,
        block_id: blockId,
        trial_id_prefix: `countdown_${blockId}`,
        stim: { color: "white", height: 48, units: "pix" }
      }).map(t => ({...t, exclude_from_reduced: true}))
    );

    const block = new BlockUnit({
      block_id: blockId,
      block_idx: blockIndex,
      settings,
      n_trials: trialPerBlock
    }).generate_conditions({
      func: build_eefrt_offer_conditions,
      args: [conditionGenerationConfig]
    });

    block.conditions.forEach((condition, trialIndex) => {
      const trial = new TrialBuilder({
        trial_id: next_trial_id(),
        block_id: block.block_id,
        trial_index: trialIndex,
        condition: conditionLabels[0] ?? "offer"
      });
      trial.setTrialState("subject_id", settings.subject_id);
      trial.setTrialState("run_mode", demo ? "demo" : "human");
      trial.setTrialState("synthetic_fixture", demo);
      trial.setTrialState("schedule_seed", block.seed);
      run_trial(trial, condition, {
        settings,
        stimBank,
        block_id: block.block_id,
        block_idx: blockIndex
      });
      compiledTrials.push(trial.build());
    });

    compiledTrials.push(
      buildWaitTrial(
        {
          trial_id: `block_break_${blockIndex}`,
          condition: "block_break",
          trial_index: Number(block.conditions.length) + blockIndex
        },
        block.block_id,
        "block_feedback",
        [
          (_snapshot: TrialSnapshot, runtime: RuntimeView) => {
            const summary = summarizeBlock(runtime.getReducedRows(), block.block_id);
            return stimBank.get_and_format("block_break", {
              block_num: blockIndex + 1,
              total_blocks: settings.total_blocks,
              hard_rate: summary.hard_rate,
              completion_rate: summary.completion_rate,
              total_reward: summary.total_reward
            });
          }
        ]
      )
    );
  }

  compiledTrials.push(
    buildWaitTrial(
      {
        trial_id: "goodbye",
        condition: "goodbye",
        trial_index: Number(settings.total_trials ?? 0)
      },
      null,
      "goodbye",
      [
        (_snapshot: TrialSnapshot, runtime: RuntimeView) => {
          const summary = summarizeOverall(runtime.getReducedRows());
          return stimBank.get_and_format("good_bye", summary);
        }
      ]
    )
  );

  return compiledTrials;
}

// Visual mirror only. PsyFlow records the authoritative key stream and deadline.
function attachProgress(root: HTMLElement) {
  let current: HTMLElement | null = null;
  let cleanup = () => {};
  const observer = new MutationObserver(() => {
    const stage = root.querySelector<HTMLElement>('[data-psyflow-unit-label="effort_execution"]');
    if (stage === current) return;
    cleanup();
    current = stage;
    if (!stage) return;
    const counter = stage.querySelector<HTMLElement>(".psyflow-stage-text:last-child");
    const initial = counter?.textContent ?? "";
    const parts = initial.match(/0\/(\d+)[^0-9]+([0-9.]+)/);
    if (!counter || !parts) return;
    const goal = Number(parts[1]);
    const start = performance.now();
    let count = 0;
    const render = () => {
      const seconds = Math.max(0, Number(parts[2]) - (performance.now() - start) / 1000);
      const next = initial.replace("0/", count + "/").replace(parts[2] + " 秒", seconds.toFixed(1) + " 秒");
      if (counter.textContent !== next) counter.textContent = next;
    };
    const update = (e: KeyboardEvent) => {
      if (!e.repeat && e.defaultPrevented && !e.isComposing && e.code === "Space" && count < goal) {
        count++;
        render();
      }
    };
    window.addEventListener("keydown", update);
    const timer = window.setInterval(render, 100);
    cleanup = () => {
      window.clearInterval(timer);
      window.removeEventListener("keydown", update);
    };
  });
  observer.observe(root, {childList:true, subtree:true});
  return () => {observer.disconnect(); cleanup()};
}

export async function main(root: HTMLElement): Promise<void> {
  await run(root);
}

export default main;
