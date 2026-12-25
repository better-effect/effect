# Runner: health bounds

A health bound is a number that the runner must stay inside. Each bound comes from an incident of 2026-12-24 and has a test that replays the situation. A bound with the state `held` has no case yet, only an `it.todo` with its id. The change that repairs the cause writes the case.

- A replay runs the real code of the package with fakes for the tracker, git and the clock.
- The recorded situations hold counts, stages and times only. They hold no name, no path and no text of an issue. They are `ze-factory/domain/claims/test/fixtures/full-board.ts` and `ze-factory/domain/heavy-queue/test/fixtures/queue-window.ts`.
- Some cases replay the incident with the wrong config. They show that the bound can fail. The table marks them as `control`.
- When a change breaks a bound, repair the change. Raise a bound only when the page says why.

## The claims

Spec: `ze-factory/domain/claims/test/health-claims.spec.ts`.

| Id     | Bound                                                                                                                         | State    | Incident                                                                                  |
| ------ | ----------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| HLB-01 | N free slots and 118 review lines give at least the smaller number of different reviews in one pass                           | asserted | The pick hid 118 review lines from the slots of the same vendor. No review ran for hours. |
| HLB-02 | The same holds at the limit of open PRs for the 54 reviews of an item with a PR                                               | asserted | The same incident                                                                         |
| HLB-03 | A policy with no same-vendor reviewer claims no review of that board                                                          | control  | The same incident                                                                         |
| HLB-04 | Three lines that nobody can take hide no line: 15 slots claim 15 other items in one pass                                      | asserted | Free slots saw the same two or three unusable lines in each pick.                         |
| HLB-05 | A line that nobody can take is written at most once for each slot over 10 passes, and the issue is read at most as many times | asserted | One issue gave 690 skip events.                                                           |
| HLB-06 | At the limit of open PRs, 44 slots take the 44 lines closest to merge, and no plan and no red                                 | asserted | Slots made new work while finished work waited.                                           |
| HLB-07 | At the limit, with only new plans and reds in the list, no slot starts one                                                    | asserted | The same incident                                                                         |
| HLB-08 | A line that the limit of open PRs stops is written at most once for each slot over 10 passes                                  | held     | One issue gave about 180 `flow-limit` events after a restart.                             |

## The gates

Spec: `ze-factory/domain/gates/test/health-gates.spec.ts`. It reads the gate lists of the config file.

| Id     | Bound                                                                              | State    | Incident                                                             |
| ------ | ---------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------- |
| HLB-10 | Three rounds of green or of red on one tree run each heavy command once            | asserted | Two green runs did all their gates twice, with no `gate-pass-reused` |
| HLB-11 | A main that moves between two rounds of green gives no second run on the same tree | asserted | The same incident                                                    |
| HLB-12 | A new tree runs each heavy command one time more                                   | control  | The same incident                                                    |
| HLB-13 | A runner with no fingerprint keeps no pass, so each round runs again               | control  | The same incident                                                    |

The gates `red-proof` and `preflight` run again when main moves, because their answer depends on main. HLB-11 does not cover them.

## The heavy queue

Spec: `ze-factory/domain/heavy-queue/test/health-queue.spec.ts`. The window has 208 jobs of 21 slots in 26 minutes. The bound of HLB-31 was 5 minutes. The fair start order of the queue (`DEFAULT_MAX_PASSED`) shortens the same wait to 3.4 minutes, so the bound is 3 minutes.

| Id     | Bound                                                                  | State    | Incident                                                 |
| ------ | ---------------------------------------------------------------------- | -------- | -------------------------------------------------------- |
| HLB-30 | With the config file, no short gate waits longer than 60 seconds       | asserted | A gate of 5 seconds waited 9.4 minutes behind long jobs. |
| HLB-31 | A short gate that stands in the long group waits longer than 3 minutes | control  | The same incident                                        |
| HLB-32 | A short gate that is alone in the queue starts within one second       | asserted | The same incident                                        |

## The director

Spec: `ze-factory/domain/director/test/health-director.spec.ts`. HLB-40 and HLB-41 run with `base.selfUpdateStop` on `drain`, because the default `resume` makes no drain.

| Id     | Bound                                                                                                   | State    | Incident                                                                |
| ------ | ------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------- |
| HLB-40 | With the config file, a run that never ends holds the team at most 31 minutes in a self-update drain    | asserted | A self-update drain held all slots for 30 minutes.                      |
| HLB-41 | With no limit in the config the same drain takes longer than 31 minutes                                 | control  | The same incident                                                       |
| HLB-42 | A self update holds free slots for at most 11 minutes and ends no run                                   | held     | The same incident                                                       |
| HLB-50 | A generator that fails with the same output runs at most 2 times in one run                             | asserted | One generator failed 4 times with the same output in one run.           |
| HLB-60 | 56 removable worktrees among 240 are gone after 5 passes of 50                                          | asserted | The cleanup examined 25 worktrees in each pass and removed almost none. |
| HLB-61 | An empty scratch worktree whose run ended more than 1 hour ago is removed in the first round            | asserted | The same incident                                                       |
| HLB-70 | One timeout of `git ls-remote`, `git merge-base` or `git fetch` does not end a green hand-off as failed | asserted | One timeout of `git rev-list` ended a run of 34 minutes as failed.      |
| HLB-71 | One timeout of `git rev-list`, `git rev-parse` or `git status` does not end a green hand-off as failed  | asserted | The same incident                                                       |
