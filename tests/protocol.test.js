import { expect, it } from "vitest";
import { parsePsyflowConfig, StimBank, TaskSettings } from "psyflow-web";
import text from "../config/config.yaml?raw";
import { buildTrials } from "../main.ts";
import { build_eefrt_offer_conditions, summarizeOverall } from "../src/utils.ts";

const parsed = parsePsyflowConfig(text);
const base = TaskSettings.from_dict(parsed.task_config);
base.triggers = parsed.trigger_config;
const bank = new StimBank(parsed.stim_config);
function compile(demo) {
  return buildTrials({subject_id: 123, preview_mode: demo ? "demo" : "human"},
    base, bank, parsed.raw.condition_generation).filter(t => !t.exclude_from_reduced);
}

it("isolates preview and research and suppresses non-offer rows", () => {
  for (const demo of [true, false, true]) {
    const rows = compile(demo);
    expect(rows).toHaveLength(demo ? 3 : 48);
    expect(rows[0].trial_state).toMatchObject({
      subject_id: "123", run_mode: demo ? "demo" : "human",
      synthetic_fixture: demo, schedule_seed: expect.any(Number)
    });
    expect(rows[0].units.map(u => u.unit_label)).toEqual([
      "offer_fixation","offer_choice","ready","effort_execution","effort_feedback","reward_feedback","iti"
    ]);
  }
  expect(base.total_trials).toBe(48);
  expect(compile(true)[0].trial_state.schedule_seed).not.toBe(compile(false)[0].trial_state.schedule_seed);
});

it("balances all 24 offer cells twice", () => {
  const plan = build_eefrt_offer_conditions(48, ["offer"], parsed.raw.condition_generation, 73105);
  const cells = new Map();
  for (const encoded of plan) {
    const row = JSON.parse(encoded);
    const key = [row.offer_probability, row.hard_reward].join("/");
    cells.set(key, (cells.get(key) ?? 0) + 1);
  }
  expect(cells.size).toBe(24);
  expect([...cells.values()].every(n => n === 2)).toBe(true);
});

function play(response, response_times) {
  const t = compile(true)[0];
  const snapshot = {units:{offer_choice:{response},effort_execution:{response_times}}};
  for (const [k,v] of Object.entries(t.units[1].state_patch)) {
    snapshot.units.offer_choice[k] = typeof v === "function" ? v(snapshot) : v;
  }
  const row = {};
  t.finalizers[0](snapshot, {}, {setTrialState:(k,v)=>row[k]=v});
  expect(row.effort_deadline_s).toBe(t.units[3].duration(snapshot));
  return row;
}

it("scores only presses within the selected deadline and caps at target", () => {
  const row = play("f", [.2,.3,.4,.5]);
  expect(row).toMatchObject({choice_option:"easy",effort_required_presses:3,
    effort_press_count:3,effort_completed:true,effort_close_time:.4});
  expect(row.reward_win).toBe(row.reward_draw_u < row.offer_probability);
  expect(row.reward_amount).toBe(row.reward_win ? 1 : 0);
  expect(play("j",[.2,.3,.4,.5,3.1])).toMatchObject({effort_completed:false,
    effort_required_presses:5,effort_press_count:4,reward_win:false,reward_amount:0});
});

it("retains assigned effort but excludes timeouts from voluntary preferences", () => {
  const assigned = play(null,[]);
  expect(assigned.choice_option).toBe(assigned.fallback_choice);
  expect(assigned.voluntary_key).toBeNull();
  expect(summarizeOverall([assigned]).hard_rate).toBe("—");
  expect(summarizeOverall([assigned,play("j",[])]).hard_rate).toBe("100.0%");
});
