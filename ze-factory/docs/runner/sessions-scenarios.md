# Runner: scenarios of the sessions

Each table lists a situation of a session, the rule that the runner follows and the test that guards it. A test id is the first word of the title of the test. The rules are in `ze-factory/docs/runner/sessions.md` and `ze-factory/docs/runner/harnesses.md`.

## Start screens and keys (S)

| Scenario                                                    | The runner does                                                                                                                                              | Test                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| S1: the start ends on the trust screen of a new folder      | Sends no key. Ends the order with `start-needs-person`, saves `start-screen.txt` and names the step.                                                         | `ADSE-04`, `AD-HRC-54`, `AD-HRC-56` in `ze-factory/domain/sessions/test`             |
| S2: the screen is a known start screen with the bypass text | Same as S1. The screen needs both of its texts to match.                                                                                                     | `CSS-01`, `CSS-02` in `ze-factory/harnesses/claude/test/claude-screens.spec.ts`      |
| S3: a start screen shows during a run, not at the start     | The plugin screen does not match. A run dialog gets no key and the person is told once.                                                                      | `CSS-03`, `ADLA-05`                                                                  |
| S4: a known run dialog comes back four times                | Sends no key. The run ends `blocked-dialog` after the silence.                                                                                               | `ADLA-20`                                                                            |
| S5: a plugin lists a key for a start screen                 | The kit fails the plugin. The contract has no field for a key.                                                                                               | kit case 8, `HCT-02` in `ze-factory/contracts/harness/test/harness-contract.spec.ts` |
| S6: the place sets an API key in a project settings file    | The start stops before the harness opens, with the file named. A file with no key and a missing file both start. A file that cannot be read stops the start. | `ADSE-60`, `ADSE-61`, `ADSE-62`, `CSS-06`                                            |

## Delivery of a prompt (H)

| Scenario                                                                   | The runner does                                                 | Test                 |
| -------------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------- |
| H1: the line arrived and was not submitted, the screen is plain            | Presses one enter.                                              | `ADLA-03`, `ADLA-57` |
| H2: the line arrived and was not submitted, an approval screen is below it | Presses no key and tells the person. The send waits.            | `ADLA-56`            |
| H3: the idle status shows on an approval screen                            | Sends no prompt and no key.                                     | `ADLA-11`            |
| H4: a dialog that the runner does not know                                 | Sends no key, tells the person once and fails after 15 minutes. | `ADLA-10`, `ADLA-18` |

## Warm start (W)

| Scenario                                                              | The runner does                                                                               | Test                                |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------- |
| W1: the key of the warm harness equals the key of the real place      | Sends the order into the warm harness. No exit key and no second start.                       | `ADLW-01`, `ADWW-01`                |
| W2: the key differs                                                   | Ends the harness with its exit keys once, starts it in the real place and sends the order.    | `ADLW-02`                           |
| W3: the warm start ends on a trust or unknown screen                  | Sends no key. The first send fails with `start-needs-person` and the slot waits for a person. | `ADWM-05`, `ADLW-04`, `ADWW-05`     |
| W4: an agent is already in the terminal                               | Skips the warm start. It never ends another program.                                          | `ADWM-02`                           |
| W5: the planned place of a read only stage                            | Makes no git call and no room. It equals the later place of the same run.                     | `ADWP-01`, `ADWP-02`                |
| W6: the harness is blocked on an approval screen at the send          | Goes to the dialog path. Sends no exit key, whatever the launch key says.                     | `ADLW-05`                           |
| W7: the director restarted and the memory of keys is empty            | Acts as with no warm start.                                                                   | `ADLW-03`                           |
| W8: red, green, a job, a harness that is not listed or the key is off | Starts nothing early.                                                                         | `ADWP-03`, `ADWP-04`, `ADWW-02..04` |

## Usable harnesses (U)

| Scenario                                                          | The runner does                                       | Test                                                         |
| ----------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------ |
| U1: a plugin has a model proof, a status report and token reports | No reason. The harness is usable.                     | `HCT-USE-01`                                                 |
| U2: a part is missing                                             | One reason for each part, in the fixed order.         | `HCT-USE-02`, `HCT-USE-03`                                   |
| U3: the fixture names other reasons than the plugin has           | Kit case 27 fails with both lists.                    | `HCK-28`                                                     |
| U4: a harness has three reasons (OpenCode)                        | The self-check leaves it out with a WARN line.        | `AD-HAR-40`                                                  |
| U5: the core is a double and only the status report is missing    | The harness stays. Without the double it is left out. | `AD-HAR-41`                                                  |
| U6: a harness has a status report and no model proof              | Left out with its one reason.                         | `AD-HAR-42`                                                  |
| U7: a fifth harness is added to a local list                      | The registry and the kit pass with no other edit.     | `ZFR-10` in `ze-factory/apps/registry/test/registry.spec.ts` |

## Telemetry and prices (T)

| Scenario                                                   | The runner does                                                                             | Test                                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| T1: `CLAUDE_CONFIG_DIR` is set                             | The setup writes the settings file of that folder. A blank value uses the home.             | `CLO-10`, `CLO-09` in `ze-factory/harnesses/claude/test/claude-otel.spec.ts`       |
| T2: a row of the previous session ends after the run began | The usage reader does not sum it. A row that begins at the start of the run is summed.      | `DRR-01`, `DRR-02` in `ze-factory/adapters/telemetry/test/director-reader.spec.ts` |
| T3: the price table is older than 90 days                  | The self-check adds a WARN line with the age. A fresh table and an unreadable one add none. | `PRA-01`, `PRA-02`, `PRA-03`, `AD-CHK-40`, `AD-CHK-41`                             |

## Watch time (C)

| Scenario                                                    | The runner does                                                                                                                                                                      | Test                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| C1: the wall clock jumps 3 hours with no monotonic reading  | Shifts the screen, progress and provider times by the gap. Reports the shift in the event `watch-clock-jump`.                                                                        | `ADWA-35`, `ADSL-25` |
| C2: the machine sleeps 3 hours and the status is `unknown`  | The monotonic clock did not count the sleep, so the gap minus the monotonic gap is the shift. It moves the status time and the nudge time too. The run is not `stuck unknown-state`. | `ADWA-36`, `ADWA-38` |
| C3: a tick is 60 seconds late and the machine did not sleep | The wall gap and the monotonic gap are the same. No timer moves and no jump is reported.                                                                                             | `ADWA-37`            |
| C4: the context has no monotonic clock                      | The old wall rule decides and moves only the screen, progress and provider times.                                                                                                    | `ADWA-39`, `ADSL-26` |
