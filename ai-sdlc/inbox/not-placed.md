# Not placed

Lines of the old documents that are not in `ai-sdlc/`. Each needs a decision: place it, or drop it.

## AGENTS.md (9)

- # AGENTS.md — rules for every agent in this repository
- This is the single rules file. `CLAUDE.md` and `.gemini/settings.json` only point here. Keep it under 200 lines: Codex cuts instruction files off at 32 KiB without a warning, and long files are followed less well.
- **How the work flows:** `docs/process.md`: the labels, the issue, PR and worker tables (rows `I..`, `P..`, `W..`) and the roles (owner decision Q110, DL-189).
- **What you do in your activity:** `docs/agent-guide/runbooks/<activity>.md`. Read exactly one runbook: the one your brief or the supervisor's wake message names.
- **What to build:** the GitHub issue you claimed, then `docs/architecture/` (a read-only mirror of Google Drive).
- Google Drive is the master of specs and decisions. Only the owner and his Claude chat edit Drive. Agents never do.
- Never edit `docs/architecture/**` in a PR. The sync activity overwrites it from Drive.
- ## 2. Hard rules for code
- Work in this repository only. One repository per session.

## docs/process.md (43)

- [States and transitions](#states-and-transitions)
- [Pipeline per issue](#pipeline-per-issue)
- [Reviews and verdicts](#reviews-and-verdicts)
- [Follow-up work](#follow-up-work)
- [Code migration rules](#code-migration-rules)
- [Open items (owner decides)](#open-items-owner-decides)
- Accountable: every owner answer is on the tracker.
-   - Free the claims of workers that stopped, and restart those workers.
-   - Restart the supervisor and workers that have stalled.
- Accountable: each naming candidate reaches the owner once.
- State            | Label                      | Next states                         | Moved on by                            |
- Plan             | `stage:plan`               | Plan review                         | planner                                |
- Plan review      | `stage:plan-review`        | Test writing, Implementation, Plan  | plan reviewer, supervisor              |
- Test writing     | `stage:red`                | Test review, Implementation         | test writer                            |
- Test review      | `stage:red-review`         | Implementation, Test writing        | test reviewer, supervisor              |
- Implementation   | `stage:green`              | Code review, Test writing, Plan     | implementer                            |
- Id  | State                                                                                                                               | Event                                                                                                                                                                                                                                                              …
- I39 | backlog, work                                                                                                                       | the issue body says the owner builds it                                                                                                                                                                                                                            …
- I02 | backlog, `epic` / `kind:decision` / `kind:tracking`                                                                                 | intake pass                                                                                                                                                                                                                                                        …
- I06 | plan                                                                                                                                | plan complete                                                                                                                                                                                                                                                      …
- I14 | red-review                                                                                                                          | `APPROVED`                                                                                                                                                                                                                                                         …
- I22 | code-review                                                                                                                         | `APPROVED`, it is an owner-merge exception (section "Checks and merge-ready"), and it is merge-ready                                                                                                                                                               …
- I33 | merge + `wait:owner`, newest marker `READY FOR OWNER MERGE`, head still approved                                                    | the PR is one agents may merge (I21's condition)                                                                                                                                                                                                                   …
- I25 | merge                                                                                                                               | the PR is merged                                                                                                                                                                                                                                                   …
- I04 | any + `wait:owner`, work; newest marker `QUESTION` or `NEEDS-HUMAN`                                                                 | the owner's choice is relayed                                                                                                                                                                                                                                      …
- I05 | `kind:decision` + `wait:owner`                                                                                                      | the owner's choice is relayed                                                                                                                                                                                                                                      …
- A PR's state is GitHub's own facts: draft or ready, CI, mergeable, `review/verdict` on the head sha, and the `RED-SHA:` line.
- Id  | PR state                                                                                                                                                                                                                                                                                                                                                                                                 …
- P07 | merge-ready, a named owner-merge exception (section "Checks and merge-ready"), issue in `stage:merge` + `wait:owner`, newest marker `READY FOR OWNER MERGE sha=<head>`                                                                                                                                                                                                                                   …
- **Owner-merge exceptions** ([owner decision DL-211](https://github.com/better-effect/effect/issues/1057), there is no path list). Only these PRs wait for the owner's merge (row I22); every other PR merges the normal way (row I21):
-   1. DL-183: the development live-registry PR of #466.
-   2. DL-186: the Zephyr Cloud deploy configuration of `apps/website`, the workflow that publishes benchmark results, and anything that touches secrets or repository settings.
- **`READY FOR OWNER MERGE sha=<head>`** lists the result of each of the five checks above (check names and states, verdict and round, mergeable state, unresolved-thread count, unanswered-comment count, review decision). There is no merge lock (DL-255): the owner adds the PR to the merge queue (row P07).
- Owner decision Q47 (2 Dec 2026). "Restart with fresh context" means a new turn that gets only the worker's brief. On each pass the supervisor applies W08 first, then W04–W07 to the sessions that remain.
- Id  | State                                                                                                               | Event                                                     | Action                                                                                                                                                                                                                 …
- W01 | worker                                                                                                              | a pass starts                                             | `git fetch origin`, pick (section "Pickable"), claim, work                                                                                                                                                             …
- W02 | worker                                                                                                              | the pass found no work                                    | hold no claim, `sleep 180`, next pass                                                                                                                                                                                  …
- W03 | worker                                                                                                              | 30 minutes in a row without work                          | end the turn with `IDLE <role> <worker id> since <UTC time>`                                                                                                                                                           …
- W09 | all sessions                                                                                                        | every session stopped at once (for example a usage limit) | when capacity returns, a person restarts the provisioner, and the provisioner restarts the other sessions with fresh context. The supervisor's first pass frees the expired claims (I26)                               …
- W10 | worker                                                                                                              | the tracker refuses writes (a rate limit)                 | push the work in progress. Wait the time the tracker names, then post again. Never retry in a loop, and space the posts out. Extend the lease when the tracker allows it, else let the claim expire                    …
- Stage   | Concern                                                                          | Reads                                                                                                                                 | Writes                                                                                                                                                                    …
- Where         | What runs                                                                                                                                                                                                                                                                                                                                                                                      …
- Job id          | What it runs                                                                                                                                                |

## docs/agent-guide/prerequisites.md (1)

- ## Connect T3 Code to the outside (the owner, once)

## docs/agent-guide/start-here.md (3)

- Task (T3 title)                           | Scheduled task id                                     | Schedule                                | Model             | Runbook                  | Ends with           |
- 1. Disable the scheduled supervisor. Tell running workers to stop after their pass.
- ## 3. Run GREEN implementers (owner and teammates, VS Code)

## docs/agent-guide/teammates.md (4)

- Plan review | `plan-review.md` | `gpt-6-luna`        | Codex  |
- RED         | `red.md`         | `claude-sonnet-5-5` | Claude |
- RED review  | `red-review.md`  | `gpt-6-luna`        | Codex  |
- Leave supervisor, watchdog, sync and owner desk to the owner's machine.

## docs/agent-guide/runbooks/README.md (2)

- One file per activity. A session reads `AGENTS.md` and the one runbook its brief or wake message names. The tables every runbook refers to (rows `I..`, `P..`, `W..`), the labels and the role table are in `docs/process.md`.
- Owner desk  | `owner-desk.md`  | issues with `wait:owner` the owner answered | I04, I05                                                           |

## docs/agent-guide/runbooks/supervisor.md (1)

- Nothing to claim. The schedule runs one pass at a time.
