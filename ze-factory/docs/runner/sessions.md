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
