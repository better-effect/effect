# Runbooks

One file per activity. A session reads `AGENTS.md` and the one runbook its brief or wake message names. The tables every runbook refers to (rows `I..`, `P..`, `W..`), the labels and the role table are in `docs/process.md`.

| Activity    | File             | Takes                                       | Rows                                                               |
| ----------- | ---------------- | ------------------------------------------- | ------------------------------------------------------------------ |
| Supervisor  | `supervisor.md`  | nothing, one pass every 5 minutes           | I01, I02, I23, I26, I27, I30–I34, I36, I48, P08, P11, P12, W04–W08 |
| Watchdog    | `watchdog.md`    | nothing, one pass every 30 minutes          | I01, W04–W07                                                       |
| Sync        | `sync.md`        | `claim/sync-0`                              | I28, I29                                                           |
| Naming      | `naming.md`      | nothing, one pass every 15 minutes          | I46, I47                                                           |
| Planning    | `planning.md`    | pickable `stage:plan`                       | I03, I06, I07                                                      |
| Plan review | `plan-review.md` | pickable `stage:plan-review`                | I03, I08–I12, I48                                                  |
| RED         | `red.md`         | pickable `stage:red`                        | I03, I13, I16, I17, P01                                            |
| RED review  | `red-review.md`  | pickable `stage:red-review`                 | I03, I10–I12, I14, P02                                             |
| GREEN       | `green.md`       | pickable `stage:green`                      | I03, I15, I18, P03, P10, I37                                       |
| Code review | `code-review.md` | pickable `stage:code-review`, `stage:merge` | I03, I10–I12, I19–I22, I24, I35, P04–P06, P09, I37                 |
| Owner desk  | `owner-desk.md`  | issues with `wait:owner` the owner answered | I04, I05                                                           |

Shared conventions:

- `R=better-effect/effect`. Commands use the `gh` CLI. Inside T3 Code, the matching MCP tools (`list_issues`, `read_issue`, `comment_on_issue`, `pull_request_read`, …) do the same job.
- **Pick**: `docs/process.md`, section "Pickable", in the work order of [owner decision DL-254](https://github.com/better-effect/effect/issues/1425): issues with an open PR first, then the rest. Within each group, `priority:hotfix` → `priority:P0` → `P1` → `P2` → `P3`. Within a level, `Depends on` order, then age. Nothing else sorts. A hotfix issue comes before every other item: finish the step in hand, then take it. The numbered lists in the runbooks name the candidates to look at. All of them go through this one order. Every runbook and every wake message uses this order. **Finish before start ([owner decision DL-272](https://github.com/better-effect/effect/issues/1566)):** a RED or GREEN worker claims a new issue only when no open PR has work its stage may do. A RED worker takes a RED-approved PR waiting for GREEN as its GREEN when it did not write that RED.
- **Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode.
- **Claim**, **lease**, **release**: `AGENTS.md`, section 4. No claim, no work.
- **Move** means: swap the stage label in one command.
  `gh issue edit <n> -R $R --remove-label "<old>" --add-label "<new>"`
- **Blocked**: row I03, after the self-settle check of `docs/process.md`, "Owner questions" (DL-461). Never wait. Take the next issue.
- **A pass** is one run of Trigger → Handoff, and starts with row W01.
- **No work**: rows W02 and W03 (`sleep 180`). After 30 idle minutes, end with `IDLE <activity> <worker id> since <UTC time>`. While you wait, you hold no claim.
- **Review rounds** (plan, RED and code review): the round number and the round-3 rules are in `docs/process.md`, section "Reviews and verdicts". The same section says which findings are critical. Only those block approval. The others go to one follow-up issue, and the review approves (DL-213). Outcomes are rows I10, I11 and I12.
