# Runner: sessions and slots

Package: `ze-factory/domain/sessions`. It does the slots, the terminals, the sessions and the clear after each item. Each harness package names its own clear command: `ze-factory/harnesses/claude`, `ze-factory/harnesses/codex`, `ze-factory/harnesses/grok` and `ze-factory/harnesses/opencode`.

## Slots, terminals and the clear

- The runner makes one lasting terminal for each slot of its machine. The terminal has the name of the slot. It starts in the root of the main clone and never closes. The runner clears it after each item.
- Before each clear, the runner saves the whole transcript of the run to `transcript.txt` in the run folder. A failed save does not stop the clear. The clear command is `/clear` for Claude Code and Grok, and `/new` for Codex and OpenCode. The runner sends a work order only to a session that it has proven clear. The event log has `transcript-saved`, `session-cleared` and, when the proof fails, `session-clear-failed` and then a `session-cleared` with the value `restart`.
- The runner moves the main clone to the newest main before each work order. No prompt does it.
- The runner never ends, removes or restarts a session. It never stops the server of herdr-core. It writes to a terminal only when the label `ad=agent-director` is on it. A person also never ends, removes or restarts a session of the runner while the runner runs.
- A harness that logs in with an API key does not run. The runner checks the login kind of each harness, and it starts each session without the key variables.
- When the terminal of a slot ends or is gone, the runner opens a new terminal with the same name and writes its address to the state file. An open run stays open. The event log has `session-lost` with the reason that herdr-core gives. A new terminal gets a harness only when a shell is in the foreground. The runner waits up to 15 seconds for the shell. It ends a program only when it is a known harness.

## What a harness plugin states

- The contract is `HarnessPlugin` in `ze-factory/contracts/harness`. The runner holds no harness name. It asks the plugin.
- `install.binary` is the program that the runner looks up and starts. The binary can differ from the id of the plugin. The install check runs `<binary> --version`. A machine where only the id is on the path has no install. The start command always begins with the binary.
- `usage.processNames` lists the names that a running session shows as its process in a terminal. The runner maps a process in a terminal to a plugin with these names and with the binary. It reuses the list that the usage report already reads, so a name lives in one place.
- No two plugins of the registry may list the same binary or process name. The kit case `HC-registry-01` fails the registry when two plugins do. Case 22 fails a plugin with a blank binary or a process name listed twice. Case 21 fails a plugin with no process name.
- `clear.command` is the text that the runner sends to clear the session. `clear.proof` judges the screen after that command. It takes the screen and the marker, the words of the earlier task, and answers `cleared`, `not-cleared` or `unknown`.
- The runner counts a clear as proven only on `cleared`. A screen that still holds the marker is `not-cleared`. A blank screen or a screen of control codes is `unknown`. The runner treats `unknown` as not proven. It checks the screen again, and when the proof stays missing it ends the harness and starts it again.
- The shared `markerClearProof` is what the four plugins use today. A plugin that needs other screen words writes its own function.
- Case 23 of the kit runs the proof of each plugin on fixture screens. Each fixture has a cleared screen, a screen with leftovers and a garbled screen.

## The session host contract

The runner reaches the terminals through a session host. The contract is `ze-factory/contracts/session-host/src/session-host.ts`. The only host today is herdr-core. Its plugin is `ze-factory/adapters/session-host-herdr/src/herdr-host.ts`.

A host plugin has two parts. The profile is plain data. The port is the object that talks to the host.

- The profile holds the id, the display name, the tested version, the default command, the names of three variables, and the texts of the check lines. The three variables name the command, the placement and the terminal of the person who runs the runner. The profile is `SessionHostProfile` in `ze-factory/contracts/session-host/src/session-host.ts`.
- The port is `SessionHost` in the same file. A row of the terminal list is `HostTerminal`.

These members of the port are generic. Each host must have them.

- `name` is the display name that the messages of the runner use.
- `workerRules` is a list of one-line rules for the workers. The work order and the job order print them as one block, after the main clone rule and before the gate rule.
- `version`, `answers` and `instanceID` probe the host. `answers` is false when the host runs but does not answer. A host that is missing fails with the code `not-installed`.
- `gaps` lists what the host lacks, compared with the contract that the plugin was tested against. An empty list means no gap.
- `terminals` lists each terminal with its name, its address, the flag `ours`, its slot, its placement and its agent.
- `open` makes a terminal for a slot. The optional `placement` says where the terminal shows. A taken name fails with `name_taken`.
- `terminalLabels` and `label` read and write the labels of a terminal. `place` and `placementOf` write and read its placement. Each host keeps the placement in its own way.
- `send`, `keys`, `read`, `foreground` and `agent` write to a terminal and read it.

## The safety rules of the host

Each host must keep these rules. The contract kit proves them.

- A write goes only to a terminal that carries the label `ad=agent-director`. A write to any other terminal fails with `not_ours` and changes nothing. The write members are `send`, `keys`, `label` and `place`.
- The runner never kills, removes, keeps or restarts a terminal or the core. The contract has no member for it.
- An unknown terminal fails with `not_found`. A transport fault gives a code of no answer. A reply that the plugin cannot read gives `bad-json`.

## How a host plugin keeps herdr out of the code

Only the plugin of a host names that host. The domain packages and the command line take every host word from the profile or the port.

- The flag `--hc` and the variable `AGENT_DIRECTOR_HC` give the command. The flag `--space` and the variable `AGENT_DIRECTOR_SPACE` give the placement. The profile names the variables. The command line keeps the flags.
- The label `herdr.space`, the RPC method names, the `connect` argument and the version check of the herdr-core contract live in `ze-factory/adapters/session-host-herdr`.
- The rule that forbids `hc kill` and the other commands is `HERDR_WORKER_RULES` in `ze-factory/adapters/session-host-herdr/src/herdr-profile.ts`. The work order prints it as rule 10. The job order prints it as rule 8.

## How to add a host

1. Make a package `ze-factory/adapters/session-host-<name>`. Export a `SessionHostPlugin` from its index. Build the port from `HostConnectInput`: the command, the exec port and the program lookup.
2. Add the plugin to `SESSION_HOSTS` in `ze-factory/apps/registry/src/session-hosts.ts`.
3. Export a `HostKit` from a `./testkit` export of the package, like `herdrHostKit` in `ze-factory/adapters/session-host-herdr/src/testkit/herdr-kit.ts`. The kit gives a world with an in-memory host, a way to add a terminal that the runner does not own, a way to break the transport, and a host that is not installed. A kit never starts a real host.
4. Add the kit to the table `KITS` in `ze-factory/apps/registry/test/session-hosts.spec.ts`. The table has one key for each registered host, so a host without a kit fails the type check.
5. Run `pnpm nx run-many -t typecheck,lint,test -p zf-session-host-contract zf-registry` and the package of the new host. Each case `SH-<id>-NN` of `hostContractCases` must pass.

The kit is `hostContractCases` in `ze-factory/contracts/session-host/src/testkit/cases.ts`. It has thirteen cases. They open, reuse, label, place, send, read and probe a terminal. They also check an unknown terminal, a terminal that the runner does not own, a taken name, a broken transport, a malformed reply and a missing host. The in-memory fake is `fakeSessionHost` in `ze-factory/support/testkit/src/fake-session-host.ts`. The fake lives in the testkit package, so the contract package depends on no support package. The registry runs the kit for each registered host.
