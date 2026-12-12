# H000019 EEfRT

Browser companion to T000019. Run the PsyFlow web host and select `?task=H000019-eefrt`. Use the participant entry for research and “Try with demo details” for a three-offer walkthrough. The optional voice recording is disabled by default.

Research has 48 offers, with each of 24 probability and reward cells shown twice. Choose F for low effort (30 Space presses in 7 seconds for ¥1.00) or J for high effort (100 in 21 seconds for the displayed reward). The demonstration uses three presses in two seconds or five in three seconds. Only spacebar keydowns accepted by PsyFlow count. Operating-system repeats are ignored. Stop pressing when the progress display reaches the goal.

The browser records for the full selected window. Its live counter provides visual feedback. Scoring uses the recorded event times up to the deadline, stops credit at the required count and stores the time of that press as `effort_close_time`. The desktop version can advance immediately at that threshold. Keep this timing difference in mind when comparing sessions. Browser trigger codes describe software events and do not establish hardware timing.

Each reduced row is one offer. For research, require `run_mode=human` and `synthetic_fixture=false`. Retain `subject_id`, `schedule_seed`, `fallback_choice` and `reward_draw_u` for replay. A choice timeout assigns the planned fallback and leaves `voluntary_key` empty. Exclude these rows from voluntary preference rates. Include them in overall completion and earnings. A win requires completed effort and a draw strictly below the offer probability. Do not pool older summary rates that included assigned choices with the new voluntary rates.

Regression cases in `tests/protocol.test.js` cover schedule balance, profile isolation, deadline filtering, reward scoring and assigned choices.
