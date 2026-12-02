# Runbooks

One file per activity. A session reads `AGENTS.md` and exactly one runbook. The flow between activities is in `docs/process.md`.

| Activity    | File             | Takes issues labelled | Hands off with                        |
| ----------- | ---------------- | --------------------- | ------------------------------------- |
| Supervisor  | `supervisor.md`  | none                  | the status issue                      |
| Sync        | `sync.md`        | none                  | a sync PR, comments on touched issues |
| Planning    | `planning.md`    | `stage:plan`          | `stage:plan-review`                   |
| Plan review | `plan-review.md` | `stage:plan-review`   | `stage:red` or `stage:plan`           |
| RED         | `red.md`         | `stage:red`           | `stage:red-review`                    |
| RED review  | `red-review.md`  | `stage:red-review`    | `stage:green` or `stage:red`          |
| GREEN       | `green.md`       | `stage:green`         | `stage:code-review`                   |
| Code review | `code-review.md` | `stage:code-review`   | `stage:merge` or `stage:green`        |

Shared conventions used by every runbook:

- `R=better-effect/effect`. Commands use the `gh` CLI; inside T3 Code the matching MCP tools (`list_issues`, `read_issue`, `comment_on_issue`, `pull_request_read`, …) do the same job.
- **Pick** means: list the open issues with your stage label, drop those labelled `blocked` or `needs-human`, drop those with an open "Depends on" issue, take the oldest first.
  `gh issue list -R $R --state open --label "<stage label>" --search "-label:blocked -label:needs-human sort:created-asc" --json number,title`
- **Claim**, **lease**, **release**: `AGENTS.md`, section 4. No claim, no work.
- **Move** means: swap the stage label in one command.
  `gh issue edit <n> -R $R --remove-label "<old>" --add-label "<new>"`
- **Blocked**: `AGENTS.md`, section 6. Never wait; take the next issue.
- **A pass** is one run of Trigger → Handoff. Every pass starts with `git fetch origin`.
- **Worker loop** (`docs/process.md`, section "Worker loop and liveness"; owner decision Q47): when a pass finds nothing to pick, do not end. Wait 3 minutes (`sleep 180`), fetch, and check your queue again. After 30 minutes in a row with no work, end your turn with the line `IDLE <activity> <worker id> since <UTC time>`. The supervisor wakes you when your stage has work. While you wait you hold no claim.
