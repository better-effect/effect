# Runner: harnesses

A harness is a coding agent that the runner starts in a terminal. Each harness is one plugin package under `ze-factory/harnesses/`: `claude`, `codex`, `grok` and `opencode`. The registry `ze-factory/apps/registry/src/harnesses.ts` lists them. The contract is `ze-factory/contracts/harness`. The runner holds no harness name. It asks the plugin.

## What a harness plugin states

- The contract is `HarnessPlugin` in `ze-factory/contracts/harness/src/contract.ts`.
- `install.binary` is the program that the runner looks up and starts. The binary can differ from the id of the plugin. The install check runs `<binary> --version`. A machine where only the id is on the path has no install. The start command always begins with the binary.
- `usage.processNames` lists the names that a running session shows as its process in a terminal. The runner maps a process in a terminal to a plugin with these names and with the binary. It reuses the list that the usage report already reads, so a name lives in one place.
- No two plugins of the registry may list the same binary or process name. The kit case `HC-registry-01` fails the registry when two plugins do. Case 22 fails a plugin with a blank binary or a process name listed twice. Case 21 fails a plugin with no process name.
- `session.startCommand` takes the model, the slot and a place with a required root, writable folders and the flag `confine`. It gives the start words of the harness. A word that holds a path is one word, also when the path has a space. A relative path adds no word. Cases 23 to 26 of the kit check this.
- `session.bare` is the bare start of the harness: `args` (words that the start command ends with), `env` (variables of the start environment) and `kept` (the notice for the summary). A bare start turns off the skills, hooks, plugins, MCP servers, user instructions and memory of the person who runs the director, as far as the command line and the environment of the program allow. The `kept` text says what stays loaded and cannot be turned off. It is the start notice, unless the plugin sets its own. A plugin can add `discover`: an async step that returns more start words (`BareFound`: `words`, `counts`, `failed`). The sessions domain calls it before it builds the start line (`ze-factory/domain/sessions/src/session-bare.ts`) and appends the words after the command. The step takes its ports from the host (`exec`, `userHome`, `env`), so the plugin factory stays pure, and it never fails: an error is a `failed` line with the first error line and no output of the program. Codex uses it for its skills and MCP servers (`ze-factory/harnesses/codex/src/bare-discovery.ts`). A plugin with no bare flags uses `NO_BARE`. The kit case 28 checks that the bare words end the start command, that the bare variables are in the start environment, that no bare word or variable names an API key, and that a bare start that changes something has a `kept` text. See "A bare start" in `ze-factory/docs/runner/sessions.md`.
- `session.exitKeys` lists the keys that end the harness, one list for each try. The runner types them and proves the end. The kit case 9 fails a plugin with empty exit keys.
- `session.dialogs` lists the start screens of the harness. See the section "Start screens".
- `session.denyPrompts` lists the permission prompts of a running session that the runner may deny, each as `{name, patterns, allow, deny, footer, after}`. `after` holds the keys of the confirm step, which the runner sends only when the screen shows the selector on the deny option. Before that it sends only the deny number. It lists a prompt only when its exact screen text is on record. Claude Code lists one. The rules are in `ze-factory/docs/runner/sessions.md`, section "Permission prompts in a running session".
- `auth.placeKeyFiles(root)` lists the project settings files of a place that can set an API key. `auth.placeKeyKind(text)` tells for the text of one file if it is `clean`, sets a `key` or is `unreadable`. The runner stops a start when a file of the place sets a key.
- The plugin has no clear command and no clear proof. The contract keeps no screen words of an earlier task.

## When a harness is usable

A harness is usable when the runner can prove three things about it:

- The model proof: the plugin states how a session shows that it runs the model of the order (`models.proof`).
- The status report: a session reports its status, idle or busy, to the host (`session.reportsStatus`).
- The token report: the usage reader gives tokens for the session (`usage.tokens` is not `none`).

`unusableReasons(plugin)` in `ze-factory/contracts/harness/src/contract.ts` returns the reasons that a plugin is not usable, in this order: `no-model-proof`, `no-status-report`, `no-token-report`. An empty list means the plugin is usable. The kit case 27 checks that the list of the fixtures is the list that the function gives.

The self-check of the runner (`ze-factory/apps/cli/src/harness-checks.ts`) uses the same function. A harness with a reason is left out of the runs and gets the line `<id> is not usable yet: <reasons>; left out`. The check fails when no harness is usable. OpenCode is not usable yet: it has no model proof, no status report and no token report.

## A harness command that gets no answer

- A harness command of a check (`--version`, the login status, the model list) that gets no output is asked again, at most 3 tries, with a wait of 0.3 and then 0.6 seconds (`outputOf` in `ze-factory/contracts/harness/src/shared.ts`). An answer with a non-zero exit code is an answer and is not asked again. Three lost answers give no output, and the harness is left out of that start.
- A restart by the supervisor never ends because of that. A harness that is installed, reports its status and has lines in the saved answer, but whose login or model check fails, keeps its lines. Its check failure is a warning, the runner lists it in `leftOut` of the plan, and its slots start parked with the cause `harness-left-out`. No key and no harness start goes to them. The probe asks the login of the harness again after the wait of a slot park (15 minutes, doubled by each failed probe, at most 4 hours). When the login answers `subscription`, the park lifts and the slot starts as any slot that has not started.

## Start screens

A start screen is a screen that a harness shows before its prompt, for example a trust screen for a new folder or a bypass-mode screen. The plugin lists each one as `{name, patterns, when, step}`.

- `name` and `patterns` tell the runner that the screen is this one.
- `when` is `start` for a start screen and `run` for a dialog that shows in a run. The runner answers neither.
- `step` is one sentence for a person. It names the one-time step in `ai-sdlc/humans-readme/prerequisites.md`.
- A start screen has no keys. The contract has no field for a key, and the kit case 8 fails a plugin whose screen has a key or no step.

The runner never answers a start screen. It ends the order with `start-needs-person`, saves the screen as `start-screen.txt`, logs `start-screen-known` and tells the person the step. The rules are in `ze-factory/docs/runner/sessions.md`.

The Claude plugin lists three start screens: the trust screen, the bypass-mode screen and the one-time notice about autocompact. For a session that only reads and answers, the plugin puts one `Read` rule for each read-only folder of the place in the settings of the start, so the session reads the main clone with no approval. It also blocks each write outside the run folder and the worktree. The code is `claudeReadRules` and `permissionsOf` in `ze-factory/harnesses/claude/src/bare.ts`. The code is `CLAUDE_START_SCREENS` in `ze-factory/harnesses/claude/src/claude.ts`.

## How to add a harness

1. Make the package `ze-factory/harnesses/<id>` with the tag `zf:harness`. Export a factory function that returns the plugin.
2. Add a contract spec that runs the kit `harnessContractCases` with the fixtures of the plugin, as the other four packages do. Fill `unusable` with the list that `unusableReasons` gives.
3. Add one line to `ze-factory/apps/registry/src/harnesses.ts` and the package to the dependencies of `ze-factory/apps/registry/package.json`.
4. Run `pnpm install`, `pnpm nx sync` and `pnpm gen:lint-config`.
5. Add the price rows of the models to `ze-factory/support/pricing/prices.json`.
6. For a new vendor, add its line to `ai-sdlc/repository/config/models.md`.
7. List the harness in the human docs: `ai-sdlc/humans-readme/prerequisites.md`, `teammates.md` and `telemetry.md`.
8. The check `ze-factory-harness-words` fails a source of `contracts`, `domain` or `adapters` that names a harness. Keep the name in the harness package and in the apps.

The registry spec `ze-factory/apps/registry/test/registry.spec.ts` takes its expected ids from the registry. A new harness needs no edit there. The case ZFR-10 shows that a fifth factory passes.
