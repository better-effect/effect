# Start here — how a person starts and runs the agent team

For the owner. Teammates who join with their own T3 Code read `docs/agent-guide/teammates.md`. Agents read `AGENTS.md` and their runbook instead. The process itself is in `docs/process.md`.

## 1. Before the first start

The one-time set-up is in `docs/agent-guide/prerequisites.md`: labels and the status issue (done), `gh` and the clean-room reference on each machine, and connecting T3 Code over MCP. The team can start before the CI items (S-2 to S-5) land; that file names the fallback for each.

Instruction files per tool: Codex and Antigravity read `AGENTS.md`; Claude Code reads `CLAUDE.md`, which imports it; Gemini CLI reads it through `.gemini/settings.json`.

## 2. Start the team (owner)

Two T3 scheduled tasks run the team, both in the effect project (T3 project `26f6178d-a4cd-4459-a95e-404d0769f544`, environment `6008f646-9c6b-4347-96b9-10e40242f6bc`), both on `claude-opus-5-5`, runtime mode `full-access`, a fresh session each run. Their prompts only point at a runbook; every standing instruction lives in the runbooks and `docs/process.md` (owner decision DL-219), so a new rule never needs a prompt change.

| Task                                      | Schedule         | Runbook                  | Ends with           |
| ----------------------------------------- | ---------------- | ------------------------ | ------------------- |
| supervisor (every 5 min)                  | every 5 minutes  | `runbooks/supervisor.md` | the `PASS` line     |
| overnight dogfood watchdog (every 30 min) | every 30 minutes | `runbooks/watchdog.md`   | the `WATCHDOG` line |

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

The supervisor assigns models and starts the T3 sessions for Sync, Planning, Plan review, RED (2), RED review and Code review. It does not start the GREEN sessions.

Q110 cutover (once), because the docs name labels that exist only after the migration: (1) disable the scheduled supervisor and tell running workers to stop after their pass; (2) merge the PR of #814; (3) run its label migration on a fresh inventory, converting every live legacy label by its meaning: `red-dispute` becomes `stage:red` plus a `DISPUTE` comment; `blocked`, `needs-human` and `owner-merge` become `wait:owner` with their marker comment; `blocked-by-decision` on a work issue whose review decision has its own issue (for example #402 and #778) becomes a `Depends on` link to that issue (row I11, no `wait:owner` on the work issue), and the decision issue gets `kind:decision`, `wait:owner` and a `QUESTION` comment; any other `blocked-by-decision` becomes `wait:owner` with a `QUESTION` comment that names the open decision; (4) check `gh label list` and that no legacy label is left; (5) switch the scheduled prompt to the text above and enable it.

## 3. Run GREEN implementers (owner and teammates, VS Code)

Open the repository in VS Code, start a Claude Code session on Claude Sonnet, and paste:

```
You are worker <login>/<machine>/green-<slot>, model claude-sonnet-5-5. Activity: green.
Read AGENTS.md and docs/agent-guide/runbooks/green.md and run passes until you print IDLE.
```

Use a different `<slot>` for every session on the same machine: worker ids are unique, and a subagent has no id of its own (row W08). Two GREEN sessions in total is the starting size; add one only when the supervisor log recommends it. Any other activity can be started by hand the same way with its own runbook name — that is also the fallback when T3 delegation is down (open item O-5).

## 4. Your part while it runs

- **Answer questions in batch.** `gh issue list -R $R --label wait:owner`, or the view in #730 (owner merges at the top). Decide with your Claude chat; it records decisions on Drive, and an owner-desk session posts the `ANSWER` and removes the label (`runbooks/owner-desk.md`).
- **Merge the owner-merge exceptions** (DL-211: only those named in `docs/process.md`, "Checks and merge-ready"). The `wait:owner` issues in `stage:merge` whose newest marker is `READY FOR OWNER MERGE` (lines `READY FOR OWNER` in #730). Take the merge lock `claim/merge-0` first (row P07).
- **Read the supervisor log** #731 for open PRs, stage counts, freed claims and recommendations.
- **Edit Drive, not the mirror.** Spec changes go to Drive; the sync activity brings them in.

## 5. Stop the team

Disable both scheduled tasks (the watchdog first, or it enables the supervisor again). Running workers finish their pass, release their claims and print `IDLE`. Claims left behind expire after 60 minutes; delete leftover `claim/*` branches with `gh api -X DELETE repos/$R/git/refs/heads/claim/<name>`.
