# Start here — how a person starts and runs the agent team

For the owner. Teammates who join with their own T3 Code read `docs/agent-guide/teammates.md`. Agents read `AGENTS.md` and their runbook instead. The process itself is in `docs/process.md`.

## 1. Before the first start

The one-time set-up is in `docs/agent-guide/prerequisites.md`: labels and the status issue (done), `gh` and the clean-room reference on each machine, and connecting T3 Code over MCP. The team can start before the CI items (S-2 to S-5) land. That file names the fallback for each.

Instruction files per tool: Codex and Antigravity read `AGENTS.md`. Claude Code reads `CLAUDE.md`, which imports it. Gemini CLI reads it through `.gemini/settings.json`.

## 2. Start the team (owner)

- The slots list in `ai-sdlc/setup/sessions.md` names each worker: its id, its model, its vendor and its schedule.
- Each slot runs from its own scheduled task in the session tool. The task starts a fresh session with the brief of the slot.
- The ids of the sessions and the scheduled tasks stay in the session tool. They are not in the repository.

## 3. Run GREEN implementers (owner and teammates, VS Code)

Open the repository in VS Code, start a session on the author model (`AI_SDLC_AUTHOR_MODEL` in your `.env`, `ai-sdlc/setup/models.md`), and paste:

```
You are worker <login>/<machine>/green-<slot>, model <author model>. Activity: green.
Read AGENTS.md and docs/agent-guide/runbooks/green.md and run passes until you print IDLE.
```

Use a different `<slot>` for every session on the same machine, because worker ids are unique. A subagent has no id of its own (row W08). Start with two GREEN sessions in total. Add one only when the supervisor log recommends it. You can start any other activity by hand the same way, with its own runbook name. This is also the fallback when T3 delegation is down (open item O-5).

## 4. Your part while it runs

- **Answer questions in batch.** `gh issue list -R $R --label wait:owner`, or the open issue with the label `kind:question-queue` (owner merges at the top). Decide with your Claude chat. It records decisions on Drive. An owner-desk session posts the `ANSWER` and removes the label (`runbooks/owner-desk.md`).
- **Merge the owner-merge exceptions** (only those named in `docs/process.md`, "Checks and merge-ready"). These are the `wait:owner` issues in `stage:merge` whose newest marker is `READY FOR OWNER MERGE` (lines `READY FOR OWNER` in the question queue). Add each to the merge queue (row P07, `gh pr merge <pr> --squash --auto`). There is no merge lock.
- **Read the sweep log**, the open issue with the label `kind:sweep-log`, for open PRs, stage counts, freed claims and recommendations.
- **Edit Drive, not the mirror.** Spec changes go to Drive. The sync activity brings them in.

## 5. Stop the team

Disable both scheduled tasks (the watchdog first, or it enables the supervisor again). Running workers finish their pass, release their claims and print `IDLE`. Claims left behind expire after 60 minutes. Delete leftover `claim/*` branches with `gh api -X DELETE repos/$R/git/refs/heads/claim/<name>`.
