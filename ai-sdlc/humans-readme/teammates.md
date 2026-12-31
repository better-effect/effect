# Teammates: join the team with herdr-core and your own harness

For a person who runs agent sessions on their own machine next to the owner's team. The owner's guide is `start-here.md`. Your sessions work with everyone else only through GitHub: issues, claim refs and PRs. You start one program, the runner. It picks, claims and gives each session one work order. The runner picks the items. You may name some first with `--first` (section 6).

## 1. Prerequisites

- Write access to `better-effect/effect` for your GitHub account. Run `gh auth login`, then check that `gh auth status` is green.
- Node 24 or newer and pnpm, at the version of `ai-sdlc/repository/setup/toolchain.md`.
- herdr-core (the `hc` command). `hc server status --json` must show that the server runs. If you used the old Herdr terminal program, remove its hooks: `herdr integration uninstall <harness>` for each harness.
- At least one harness, logged in with a subscription: Claude Code, Codex or Grok. OpenCode is not usable yet: it gives no proof of the model, no status and no token report, so the runner leaves it out. The runner leaves out a harness that logs in with an API key. It refuses to start while a key variable is set, such as `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`: unset it.
- The local telemetry collector: `pnpm setup-otel` (`telemetry.md`).
- The per-machine steps in `prerequisites.md`: the clone and the clean-room reference.

## 2. Start

1. In your clone, with no changed file, run `pnpm contribute`. The runner moves the clone to the newest `origin/main`.
2. The runner checks the machine. Each failed check prints its fix. Fix it and start again.
3. Answer the questions: your machine name, your prefix, then for each harness the count of workers, the model and the stages. Answer 0 workers to skip a harness. For the stages, the runner shows a menu in the order of the process. Move with the up and down keys, mark a stage with the space key, and press Enter. No mark lets the workers of the line take every stage. When the input is no terminal, the runner prints a numbered list in place of the menu: type the numbers of the list, such as `2 10`, or its names. The stage names are `plan`, `plan-review`, `red`, `red-review`, `green`, `code-review`, `merge` and `decide`. Two short words name a group: `review` is every review stage, and `implementation` is `red` and `green`. `pnpm contribute --setup` offers the machine name, the prefix and the lines of last time: press Enter to keep each one. After each line the runner asks if you want one more line for the harness, with another of its models. For example: 1 worker on the deep plan model for `plan`, 3 workers on the plan model for `plan, review`, and 10 workers on the author model for `implementation`. The summary names each stage that no worker of your machine takes. The runner offers only the models that the team may use. The runner sets no limit on the count of workers: choose a count that your machine and your subscription can carry.
4. Read the summary: the slots, the caps, the repository and your login. "This run writes to the repository as you."
5. Type `go`. The runner posts a start line on the sweep log, the open issue with the label `kind:sweep-log`, and starts one session for each slot.

The next start reuses your answers. `pnpm contribute --setup` asks again. `pnpm contribute --dry-run` runs the checks and the pick, writes nothing to GitHub and starts no session. The commands of the runner are in `ai-sdlc/repository/setup/runner.md`.

## 3. Your worker ids

A worker id is `<login>/<machine>/<prefix>-worker-<n>`. Agree your prefix with the owner in the sweep log. The prefix is necessary on each machine: two sessions with one id read the claims of each other as their own. The runner makes the ids. Never start a session with an id of a slot by hand.

## 4. What you see in herdr-core

- One terminal for each slot, with the name of the slot. `hc ls --label ad=agent-director --table` lists them.
- The summary of each terminal: the item, its state and the phase of the run.
- A session that waits for a person shows as blocked, with the label "needs you" and a warning in the terminal of the runner. Answer it in the terminal, or stop the runner.
- `hc attach <slot>` shows one session. `ctrl+\` detaches. `hc read <slot> --lines 120` prints its screen.
- `pnpm contribute --status` prints each slot with its harness, its model, its phase, its item and its session state.

## 5. Stop

- `ctrl+c` once in the terminal of the runner: no new pick. Each running run ends by itself, then the runner posts its end line and exits.
- `ctrl+c` twice: the runner ends within 10 seconds. The runs stay in their sessions with their claims, and the next start takes them back. Start again within 15 minutes, before the leases end.
- From another terminal: `pnpm contribute --stop`, or `pnpm contribute --stop now`. The second one stops each run now and releases its claim with the reason `stopped`. The worktrees stay. `pnpm contribute --stop resume` starts the runner again and keeps the runs. A stop by a person holds: the next start prints the hold, and your `go` lifts it.
- The owner can stop every runner with the line `STOP CONTRIBUTE` in the body of the sweep log.
- Do not end, remove or restart a session of the runner, and do not run `hc server stop`, while the runner runs. Do not release a claim by hand: the runner does it, and a claim that stays after a crash ends with its lease.

## 6. An item first

`pnpm contribute --first <n>` works that item first, when a slot may work it. `--only <n>,<n>` allows only these items. `--once` stops after the first finished run. `--max-items <n>`, `--max-items-per-slot <n>`, `--max-minutes <n>` and `--max-prs <n>` set caps for one start.

## 7. The single-job slots

`pnpm contribute --jobs sweep,watch` adds the sweep and the watch on this machine. The jobs are `sweep`, `watch`, `polish`, `heal` and `triage`. One machine at a time runs each job: the others wait and take over when the lease ends. The watch runs on a model of another vendor than the sweep. Run the jobs only when the owner asks for it.

## 8. Where things are

- The home folder of the runner is `~/.better-effect/agent-director`, or the folder in the variable `AGENT_DIRECTOR_HOME`. It holds your answers, the state of the slots, the lock, the stop file and the event log `events.jsonl`.
- The run folder of each run is `.worktrees/runs/<run id>` in your clone. It holds the work order, the result file and the logs of the run.
- What the runner does is in `ai-sdlc/common-knowledge/team-tools/runner.md`.
