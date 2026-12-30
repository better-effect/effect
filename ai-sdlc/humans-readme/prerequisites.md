# Prerequisites — one-time set-up

Everything here is done once, not per run. `ai-sdlc/humans-readme/about.md` describes the running process and assumes this is done. `ai-sdlc/humans-readme/start-here.md` says how to start the team after this is done.

## Done

- **S-1**
  - Item: The process labels. The current list, with their meaning, is in `ai-sdlc/common-knowledge/tracker/labels.md`
  - State: created
- **S-8**
  - Item: The team pages are found by label: the question queue (`kind:question-queue`) and the sweep log (`kind:sweep-log`). Each rotates at 2000 comments.
- **S-9**
  - Item: Gate input `ai-plans/rows` tracked in git
  - State: merged
- **S-2**
  - Item: CI workflow (`.github/workflows/ci.yml`) on `pull_request` and `merge_group`, run as parallel jobs plus a final job named `CI`: `nx affected` over the gate targets with `--base=origin/main`, and in the setup action of its jobs (`.github/actions/setup/action.yml`) a step that fetches the clean-room reference at its pinned commit
  - State: running
- **S-3**
  - Item: The merge queue on `main` (squash), with the `merge_group` workflow running the full `pnpm check`.
  - State: enabled

Repository settings: only squash merging is allowed, auto-merge is allowed, head branches are deleted after merge. The process is written for that: a merge squashes the PR into one commit on `main`, and the RED and GREEN commits stay visible in the PR.

## Per machine (every person who runs sessions)

1. **GitHub CLI.** `gh auth status` is green for an account with write access to `better-effect/effect`.
2. **Toolchain.** Node 24 or newer and pnpm 12.6.0 are installed, and the repository is cloned.
3. **Clean-room reference.** It is upstream code, so never commit it. Fetch it once per checkout:

   ```sh
   git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src
   git -C ai-plans/upstream/effect-src checkout 713030eef4e7151d84fde7cdd122917988b2bae9
   ```

   This pin (Effect `713030e`, 2026) is the clean-room gate's input, the same commit CI checks out (`.github/actions/setup/action.yml`). It changes only together with CI. A clone that sits at an older commit needs a fetch, and then the same `checkout` command again.

   A second copy feeds only the export-drift report (`tools/scripts/export-drift-report.ts`, its `EFFECT_PIN`). It is not a gate. You need it only to run that report. The pin is Effect 4.2.0, commit `713030e` (`main` of 2026). The `effect@4.2.0` release tag itself is the earlier `b16fde22`. The full SHA of the pinned commit is `713030eef4e7151d84fde7cdd122917988b2bae9`:

   ```sh
   git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-4.2.0
   git -C ai-plans/upstream/effect-4.2.0 checkout 713030eef4e7151d84fde7cdd122917988b2bae9
   ```

4. **Do not create** a `CLAUDE.local.md` or an `AGENTS.override.md`: they replace or hide the shared rules.

## herdr-core and the runner (every person who runs sessions)

The runner `pnpm contribute` starts each session in herdr-core, a program that keeps terminals alive. The runner talks to it through its API (`hc connect`): no outside driver, no thread tools and no pairing.

1. **Install herdr-core** (the `hc` command). `hc server status --json` must show that the server runs. If it does not run, start it before the runner. If you used the old Herdr terminal program, remove its hooks: `herdr integration uninstall <harness>` for each harness.
2. **Check it.** `pnpm contribute --check-core` lists each method or field of herdr-core that the runner needs and that is missing. It prints `herdr-core contract: every method and field is there` when none is missing, and ends with 0. It ends with 1 otherwise. The runner opens the API with the command `hc connect`. `--hc "<command>"` or the variable `AGENT_DIRECTOR_HC` names another command.
3. **Log in each harness** with a subscription: Claude Code, Codex or Grok. OpenCode is not usable yet, and the runner leaves it out. The runner also leaves out a harness that logs in with an API key. It refuses to start while a key variable is set, such as `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`: unset it.
4. **Install the telemetry collector** (`ai-sdlc/humans-readme/telemetry.md`). Without it the runner starts and warns that it has no usage numbers.
5. **Start the runner.** `ai-sdlc/humans-readme/teammates.md` says how: `pnpm contribute`, the questions, the summary, `go`.

## One-time steps for Claude Code

The runner never answers a trust prompt or an accept prompt of a harness, and it never allows a permission prompt. In a running session it only denies the permission prompts that a plugin lists (`ze-factory/docs/runner/sessions.md`, section "Permission prompts in a running session"). Do these three steps once, by hand, before the first run on a machine.

1. **Trust.** Run `mkdir -p <main clone>/.worktrees`. Then run `cd <main clone>/.worktrees` and `claude`. Claude Code asks "Do you trust the files in this folder?". Choose yes. Type `/exit`. Every place of the runner is a folder under `.worktrees`.
2. **Bypass mode.** In the same folder run `claude --permission-mode bypassPermissions`. Claude Code shows "Bypass Permissions mode". Choose "Yes, I accept". Type `/exit`.
3. **Notices.** A new version of Claude Code may show a notice with choices before its prompt, for example about autocompact. It may show it for one model only. In the same folder run `claude --model <model>` for each model of your lines. Answer each notice. Type `/exit`.

When a step is missing, the first Claude start stops on the prompt. The slot shows "needs you". The run ends with `start-needs-person`. The screen is in `start-screen.txt` in the run folder, and the reason names the step. Do the step. Then give the slot its go, as `ze-factory/docs/runner/sessions.md` says for a slot in `needs-person`.

Claude Code may ask again for a new child folder of `.worktrees`. Until this is checked, a Claude worker may need a person at each new worktree.

Another harness that shows such a prompt stops the same way. Answer it once by hand in `<main clone>/.worktrees`.

A place whose project settings (`.claude/settings.json` or `.claude/settings.local.json`) set an API key or an `apiKeyHelper` stops the Claude start too. Remove the key from that file.

## Disk steps for a person who ran an older runner

1. **Old scratch worktrees with a merge in progress.** An older runner kept each scratch worktree of the base `issue-branch-merged-with-main` after its order, because a merge was in progress in it. The runner never removes such a worktree. Once, look at `git worktree list`. For each worktree under `<main clone>/.worktrees/scratch/` that holds `MERGE_HEAD`, read the files first. Then run `git -c core.hooksPath=/dev/null -c core.fsmonitor=false -C <path> merge --abort` and `git worktree remove <path>` (add `--force` only after you saved the work you need). The runner of today makes no such worktree.
2. **Once a month: the Codex session files.** Codex keeps one file for each session under `~/.codex/sessions/<year>/<month>`. Delete the month folders that are older than 30 days. The runner never touches a harness home, so it does not do this. The OpenTelemetry traces keep at most 30 backups of the size that the collector config sets, so they need no step.

## Still to do (each is its own issue)

Order matters. A required check that never reports blocks every merge, so the workflow comes before the rule that requires it. Do not require a new check in the ruleset before its workflow has run green once.

- **S-4**
  - Item: Branch protection or a ruleset on `main`: PR required, required checks (CI, `review/verdict`), no force push
  - Fallback until then: the rules in `ai-sdlc/` and the checks of the runner alone
- **S-5**
  - Item: A Claude Code `PreToolUse` hook that refuses edits to frozen paths in a GREEN session (reuse `isFrozenPath` from `tools/scripts/frozen-diff.ts`)
  - Fallback until then: the CI and preflight checks catch the edit afterwards
- **S-6**
  - Item: Hot-spot files (lint catalogue, migration guide, `llms-migration.txt`) become one fragment file per entry, assembled by a build script and never committed
  - Fallback until then: on a conflict, merge main into the branch, and never resolve by dropping the other entry
- **S-7**
  - Item: Releases with release-please (deferred). It needs a personal access token as a repository secret, because pull requests opened with the default workflow token do not start CI
  - Fallback until then: no releases; versions stay 0.1.0
