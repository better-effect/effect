# Start here — how a person starts and runs the agent team

For the owner. Teammates who join with their own T3 Code read `docs/agent-guide/teammates.md`. Agents read `AGENTS.md` and their runbook instead. The process itself is in `docs/process.md`.

## 1. Before the first start

The one-time set-up is in `docs/agent-guide/prerequisites.md`: labels and the status issue (done), `gh` and the clean-room reference on each machine, and connecting T3 Code over MCP. The team can start before the CI items (S-2 to S-5) land. That file names the fallback for each.

Instruction files per tool: Codex and Antigravity read `AGENTS.md`. Claude Code reads `CLAUDE.md`, which imports it. Gemini CLI reads it through `.gemini/settings.json`.

## 2. Start the team (owner)

Two T3 scheduled tasks run the team. Both run in the effect project (T3 project `26f6178d-a4cd-4459-a95e-404d0769f544`, environment `6008f646-9c6b-4347-96b9-10e40242f6bc`). Both use `claude-opus-5-5`, runtime mode `full-access`, and a fresh session each run. Their prompts only point at a runbook. Every standing instruction lives in the runbooks and `docs/process.md` (owner decision DL-219), so a new rule never needs a prompt change.

| Task (T3 title)                           | Scheduled task id                                     | Schedule                                | Model             | Runbook                  | Ends with           |
| ----------------------------------------- | ----------------------------------------------------- | --------------------------------------- | ----------------- | ------------------------ | ------------------- |
| supervisor (every 5 min)                  | `scheduled-task:e1809fe4-9517-443a-887e-1ee1047da0d8` | interval, every 5 minutes (300000 ms)   | `claude-opus-5-5` | `runbooks/supervisor.md` | the `PASS` line     |
| overnight dogfood watchdog (every 30 min) | `scheduled-task:056cdfcf-15b6-4c5a-b65a-3c1b854e6f5f` | interval, every 30 minutes (1800000 ms) | `claude-opus-5-5` | `runbooks/watchdog.md`   | the `WATCHDOG` line |

Both prompts are exactly the text below and nothing more. A new standing owner instruction goes into the runbook through a process PR, never into a prompt. When one has to apply before that PR merges, the supervisor appends it to its prompt. The supervisor removes it again once the PR merges.

Supervisor prompt:

```
You are the supervisor of better-effect/effect. One pass, then end.
git fetch origin && git checkout --detach origin/main.
Read AGENTS.md and docs/agent-guide/runbooks/supervisor.md and run one pass.
T3: project 26f6178d-a4cd-4459-a95e-404d0769f544, environment 6008f646-9c6b-4347-96b9-10e40242f6bc;
code for repo:website and repo:benchmarks issues is in the T3 projects "website" and "benchmarks".
End with the PASS line the runbook defines.
```

Watchdog prompt:

```
You are the watchdog of better-effect/effect. One pass, then end.
git fetch origin && git checkout --detach origin/main.
Read AGENTS.md and docs/agent-guide/runbooks/watchdog.md and run one pass.
T3: project 26f6178d-a4cd-4459-a95e-404d0769f544, environment 6008f646-9c6b-4347-96b9-10e40242f6bc.
End with the WATCHDOG line the runbook defines.
```

The supervisor assigns models and starts the T3 sessions for Sync, Planning, Plan review, RED (2), RED review and Code review (six Codex sessions, `code-review-2` … `code-review-7`, DL-255). It does not start the GREEN sessions.

Q110 cutover (once). The docs name labels that exist only after the migration, so do these steps in order:

1. Disable the scheduled supervisor. Tell running workers to stop after their pass.
2. Merge the PR of #814.
3. Run its label migration on a fresh inventory. The migration converts every live legacy label by its meaning:
   - `red-dispute` becomes `stage:red` plus a `DISPUTE` comment.
   - `blocked`, `needs-human` and `owner-merge` become `wait:owner` with their marker comment.
   - `blocked-by-decision` on a work issue whose review decision has its own issue (for example #402 and #778) becomes a `Depends on` link to that issue (row I11, no `wait:owner` on the work issue). The decision issue gets `kind:decision`, `wait:owner` and a `QUESTION` comment.
   - Any other `blocked-by-decision` becomes `wait:owner` with a `QUESTION` comment that names the open decision.
4. Run `gh label list`. Check that no legacy label is left.
5. Switch the scheduled prompt to the text above. Enable it.

## 3. Run GREEN implementers (owner and teammates, VS Code)

Open the repository in VS Code, start a Claude Code session on Claude Sonnet, and paste:

```
You are worker <login>/<machine>/green-<slot>, model claude-sonnet-5-5. Activity: green.
Read AGENTS.md and docs/agent-guide/runbooks/green.md and run passes until you print IDLE.
```

Use a different `<slot>` for every session on the same machine, because worker ids are unique. A subagent has no id of its own (row W08). Start with two GREEN sessions in total. Add one only when the supervisor log recommends it. You can start any other activity by hand the same way, with its own runbook name. This is also the fallback when T3 delegation is down (open item O-5).

## 4. Your part while it runs

- **Answer questions in batch.** `gh issue list -R $R --label wait:owner`, or the view in #730 (owner merges at the top). Decide with your Claude chat. It records decisions on Drive. An owner-desk session posts the `ANSWER` and removes the label (`runbooks/owner-desk.md`).
- **Merge the owner-merge exceptions** (DL-211: only those named in `docs/process.md`, "Checks and merge-ready"). These are the `wait:owner` issues in `stage:merge` whose newest marker is `READY FOR OWNER MERGE` (lines `READY FOR OWNER` in #730). Add each to the merge queue (row P07, `gh pr merge <pr> --squash --auto`). There is no merge lock (DL-255).
- **Read the supervisor log** #731 for open PRs, stage counts, freed claims and recommendations.
- **Edit Drive, not the mirror.** Spec changes go to Drive. The sync activity brings them in.

## 5. Stop the team

Disable both scheduled tasks (the watchdog first, or it enables the supervisor again). Running workers finish their pass, release their claims and print `IDLE`. Claims left behind expire after 60 minutes. Delete leftover `claim/*` branches with `gh api -X DELETE repos/$R/git/refs/heads/claim/<name>`.
