# Start here — how a person starts and runs the agent team

For the owner and for teammates. Agents read `AGENTS.md` and their runbook instead. The process itself is in `docs/process.md`.

## 1. Before the first start

The one-time set-up is in `docs/agent-guide/prerequisites.md`: labels and the status issue (done), `gh` and the clean-room reference on each machine, and connecting T3 Code over MCP. The team can start before the CI items (S-2 to S-5) land; that file names the fallback for each.

Instruction files per tool: Codex and Antigravity read `AGENTS.md`; Claude Code reads `CLAUDE.md`, which imports it; Gemini CLI reads it through `.gemini/settings.json`.

## 2. Start the team (owner)

Start one supervisor with the prompt below, either in a T3 Code thread on `claude-opus-5-5`, or in Claude Code (VS Code, terminal) with the T3 MCP server connected; from outside T3 it launches the other sessions with `t3_thread_launch`.

```
You are worker <login>/<machine>/supervisor-1, model claude-opus-5-5. Activity: supervisor.
Read AGENTS.md and docs/agent-guide/runbooks/supervisor.md in better-effect/effect and run passes.
```

The supervisor assigns models, starts the T3 sessions for Sync, Planning, Plan review, RED (2), RED review and Code review, and writes the status issue. It does not start the GREEN sessions.

## 3. Run GREEN implementers (owner and teammates, VS Code)

Open the repository in VS Code, start a Claude Code session on Claude Sonnet, and paste:

```
You are worker <login>/<machine>/green-<slot>, model claude-sonnet-5-5. Activity: green.
Read AGENTS.md and docs/agent-guide/runbooks/green.md and run passes until you print IDLE.
```

Use a different `<slot>` for every session on the same machine. Two GREEN sessions in total is the starting size; add one only when the status issue recommends it. Any other activity can be started by hand the same way with its own runbook name — that is also the fallback when T3 delegation is down (open item O-5).

## 4. Your part while it runs

- **Answer questions in batch.** `gh issue list -R $R --label blocked`, then `red-dispute`, then `needs-human`. Decide with your Claude chat; it records decisions on Drive, posts the `ANSWER` comment and removes the label.
- **Merge risk paths.** `gh pr list -R $R --label risk-path`. Agents review them and stop at `READY FOR OWNER MERGE`.
- **Read the status issue** for stage counts, freed claims and scaling recommendations.
- **Edit Drive, not the mirror.** Spec changes go to Drive; the sync activity brings them in.

## 5. Stop the team

Tell the supervisor to stop and close the status issue. Running workers finish their pass, release their claims and print `IDLE`. Claims left behind expire after 60 minutes; delete leftover `claim/*` branches with `gh api -X DELETE repos/$R/git/refs/heads/claim/<name>`.
