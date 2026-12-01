# Start here — how a person starts and runs the agent team

For the owner and for teammates. Agents read `AGENTS.md` and their runbook instead. The process itself is in `docs/process.md`.

## 1. One-time repository set-up (owner)

1. Create the labels (set-up item S-1):

   ```sh
   R=better-effect/effect
   for l in plan plan-review red red-review green code-review merge; do gh label create "stage:$l" -R $R --color 1d76db --force; done
   gh label create blocked -R $R --color d93f0b --force
   gh label create red-dispute -R $R --color b60205 --force
   gh label create needs-human -R $R --color 5319e7 --force
   gh label create risk-path -R $R --color fbca04 --force
   ```

2. Give every open issue exactly one `stage:*` label. An issue without a plan gets `stage:plan`.
3. Create and pin the issue "Agent team status". The supervisor keeps its body current.
4. Work through set-up items S-2 to S-5 in `docs/process.md` (CI, merge queue, branch protection, the GREEN hook). The team can start before they land; the table there names the fallback for each.

## 2. What each machine needs

- The repository cloned, `gh auth status` green for an account with write access, pnpm 12.6.0 and Node 24 or newer.
- The clean-room reference, fetched once per checkout with the command in `docs/process.md`, section "Worktree and pull request flow". The other gate inputs (`ai-plans/bdd`, `ai-plans/rows`) come with the repository.
- For T3 Code: the Claude, Codex and Gemini providers signed in. Ask any thread to call `orchestrator_capabilities` and check that all three vendors answer.
- For Claude Code in VS Code: nothing beyond the extension. `CLAUDE.md` loads `AGENTS.md` by itself. To drive T3 from VS Code or from the Claude phone app, connect the T3 Code MCP server as T3's own documentation describes.

Instruction files per tool: Codex and Antigravity read `AGENTS.md`; Claude Code reads `CLAUDE.md`, which imports it; Gemini CLI reads it through `.gemini/settings.json`. Do not add a `CLAUDE.local.md` or an `AGENTS.override.md`: they replace or hide the shared rules.

## 3. Start the team (owner)

Start one supervisor, in a T3 Code thread on `claude-opus-5-5`, with this prompt:

```
You are worker <login>/<machine>/supervisor-1, model claude-opus-5-5. Activity: supervisor.
Read AGENTS.md and docs/agent-guide/runbooks/supervisor.md in better-effect/effect and run passes.
```

The supervisor assigns models, starts the T3 sessions for Sync, Planning, Plan review, RED (2), RED review and Code review, and writes the status issue. It does not start the GREEN sessions.

## 4. Run GREEN implementers (owner and teammates, VS Code)

Open the repository in VS Code, start a Claude Code session on Claude Sonnet, and paste:

```
You are worker <login>/<machine>/green-<slot>, model claude-sonnet-5-5. Activity: green.
Read AGENTS.md and docs/agent-guide/runbooks/green.md and run passes until you print IDLE.
```

Use a different `<slot>` for every session on the same machine. Two GREEN sessions in total is the starting size; add one only when the status issue recommends it. Any other activity can be started by hand the same way with its own runbook name — that is also the fallback when T3 delegation is down (open item O-5).

## 5. Your part while it runs

- **Answer questions in batch.** `gh issue list -R $R --label blocked`, then `red-dispute`, then `needs-human`. Decide with your Claude chat; it records decisions on Drive, posts the `ANSWER` comment and removes the label.
- **Merge risk paths.** `gh pr list -R $R --label risk-path`. Agents review them and stop at `READY FOR OWNER MERGE`.
- **Read the status issue** for stage counts, freed claims and scaling recommendations.
- **Edit Drive, not the mirror.** Spec changes go to Drive; the sync activity brings them in.

## 6. Stop the team

Tell the supervisor to stop and close the status issue. Running workers finish their pass, release their claims and print `IDLE`. Claims left behind expire after 60 minutes; delete leftover `claim/*` branches with `gh api -X DELETE repos/$R/git/refs/heads/claim/<name>`.
