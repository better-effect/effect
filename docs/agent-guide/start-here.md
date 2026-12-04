# Start here — how a person starts and runs the agent team

For the owner and for teammates. Agents read `AGENTS.md` and their runbook instead. The process itself is in `docs/process.md`.

## 1. Before the first start

The one-time set-up is in `docs/agent-guide/prerequisites.md`: labels and the status issue (done), `gh` and the clean-room reference on each machine, and connecting T3 Code over MCP. The team can start before the CI items (S-2 to S-5) land; that file names the fallback for each.

Instruction files per tool: Codex and Antigravity read `AGENTS.md`; Claude Code reads `CLAUDE.md`, which imports it; Gemini CLI reads it through `.gemini/settings.json`.

## 2. Start the team (owner)

The supervisor is a T3 scheduled task that runs one pass every 5 minutes, each in a fresh session, in the effect project. Its prompt only points at the runbook:

```
You are the supervisor of better-effect/effect. One pass, then end.
git fetch origin && git checkout --detach origin/main.
Read AGENTS.md and docs/agent-guide/runbooks/supervisor.md and run one pass.
T3: project <project id>, environment <environment id>;
code for repo:website and repo:benchmarks issues is in the T3 projects "website" and "benchmarks".
End with the PASS line the runbook defines.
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
- **Merge the owner-merge exceptions** (DL-211: only those named in `docs/process.md`, "Checks and merge-ready"). The `wait:owner` issues in `stage:merge` whose newest marker is `READY FOR OWNER MERGE` (lines `READY FOR OWNER` in #730). Enqueue it: `gh pr merge <pr> --squash --auto --match-head-commit <approved head sha>` (row P07; no lock in `better-effect/effect`). In `better-effect/website` and `better-effect/benchmarks`, which have no merge queue, take that repository's lock `claim/merge-0` first.
- **Read the supervisor log** #731 for open PRs, stage counts, freed claims and recommendations.
- **Edit Drive, not the mirror.** Spec changes go to Drive; the sync activity brings them in.

## 5. Stop the team

Disable the scheduled supervisor task. Running workers finish their pass, release their claims and print `IDLE`. Claims left behind expire after 60 minutes; delete leftover `claim/*` branches with `gh api -X DELETE repos/$R/git/refs/heads/claim/<name>`.
