# Start here: how a person starts and runs the agent team

For the owner. Teammates read `teammates.md`. Agents read `AGENTS.md` and the work order that the runner gives them.

## 1. Before the first start

The one-time set-up is in `prerequisites.md`: the labels, `gh` and the clean-room reference on each machine, herdr-core, and the harnesses. That file names the fallback for each open item.

Instruction files per tool: Codex and Antigravity read `AGENTS.md`. Claude Code reads `CLAUDE.md`, which imports it.

## 2. Start the team

- Run `pnpm contribute` in the main clone. The clone must have no changed file: the runner moves it to the newest `origin/main`. It checks the machine and prints each failed check with its fix. Then it asks for your machine name and your prefix, and for each harness the count of workers, the model and the stages that these workers may take. One harness can have one line for each of its models. The runner sets no limit on the count of workers. Read the summary, then type `go`. The next start reuses your answers: `pnpm contribute --setup` asks again.
- Start it once, with no `--max-minutes`. `pnpm contribute` is a supervisor: it starts the runner again after a crash or a newer version on `origin/main`, with no question. The main clone follows `origin/main` by itself when no run reads it; `--base-ref` pins it. Stop it with `ctrl+c` or `pnpm contribute --stop`.
- The runner makes one lasting herdr-core terminal for each slot. It picks, claims, writes the work order, and does each write to GitHub from the result file of the session.
- Add the single-job slots on one machine: `pnpm contribute --jobs sweep,watch,polish,heal,triage`. The watch runs on a model of another vendor than the sweep.
- The start line of each runner is on the sweep log. It names the machine and its slots.

## 3. One item first, and caps

`pnpm contribute --first <n>` works that item first, when a slot may work it. These flags limit one start:

- `--only <n>,<n>` allows only these items.
- `--once` stops after the first finished run.
- `--max-items <n>`, `--max-items-per-slot <n>`, `--max-minutes <n>` and `--max-prs <n>` set caps. With no cap, the run goes on until a person stops it.

`pnpm contribute --dry-run` runs the checks and the pick. It writes nothing to GitHub and starts no session. `--base-ref <ref>` names another ref than `origin/main` for the process files and the code of the runner.

## 4. Your part while it runs

- **Answer questions in batch.** `gh issue list -R $R --label wait:owner`, or the open issue with the label `kind:question-queue`. Decide, then post the `ANSWER` and remove the label, or ask the question desk to do it.
- **Merge the owner-merge exceptions.** These are the `wait:owner` issues in `stage:merge` whose newest marker is `READY FOR OWNER MERGE`. Add each to the merge queue (`gh pr merge <pr> --squash --auto`).
- **Read the sweep log**, the open issue with the label `kind:sweep-log`: open PRs, stage counts, the start and end line of each runner, and the recommendations.
- **Watch the sessions.** `hc ls --label ad=agent-director --table` lists them. A blocked session waits for a person: the runner prints a warning and labels the session "needs you". `pnpm contribute --status` prints each slot and its run.

## 5. Stop the team

- On one machine: `ctrl+c` once in the terminal of the runner drains: no new pick, each run ends by itself, then the runner posts its end line. `ctrl+c` twice ends the runner within 10 seconds and leaves the runs in their sessions with their claims: the next start takes them back, so start again within 15 minutes. From another terminal, `pnpm contribute --stop` drains, `pnpm contribute --stop resume` starts the runner again and keeps the runs, and `pnpm contribute --stop now` stops each run now and releases its claim with the reason `stopped`.
- On every machine: write the line `STOP CONTRIBUTE` in the body of the sweep log. Each runner drains and holds while the line is there. `STOP CONTRIBUTE <prefix>` stops one machine.
- The runner drains by itself when a cap of the start flags is reached, or when GitHub refuses its login or its permission. The end line names the reason. A drain after a cap waits at most 60 minutes for the runs that still work, then stops them now. A slot rests when a cause of its failed runs comes back with no good run between.
- A stop by a person holds: the next start prints the hold, and your `go` lifts it.
- A runner that a crash ended leaves its claims until their lease ends. The next start recovers them.

## 6. Where things are

- The home folder of the runner is `~/.better-effect/agent-director`, or the folder in the variable `AGENT_DIRECTOR_HOME`. It holds your answers, the state of the slots, the lock, the stop file and the event log `events.jsonl`. Nothing of it is in the repository.
- The run folder of each run is `.worktrees/runs/<run id>` in the main clone. It holds the work order, the result file and the logs of the run.
- What the runner does is in `ai-sdlc/common-knowledge/team-tools/runner.md`. Its commands are in `ai-sdlc/repository/setup/runner.md`. The exit codes are there too: 1 means that a check failed, and 5 means that a runner already runs on this machine.
