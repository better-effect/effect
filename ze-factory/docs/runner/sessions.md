# Runner: sessions and slots

Package: `ze-factory/domain/sessions`. It does the slots, the terminals, the sessions and the clear after each item. Each harness package names its own clear command: `ze-factory/harnesses/claude`, `ze-factory/harnesses/codex`, `ze-factory/harnesses/grok` and `ze-factory/harnesses/opencode`.

## Slots, terminals and the clear

- The runner makes one lasting terminal for each slot of its machine. The terminal has the name of the slot. It starts in the root of the main clone and never closes. The runner clears it after each item.
- Before each clear, the runner saves the whole transcript of the run to `transcript.txt` in the run folder. A failed save does not stop the clear. The clear command is `/clear` for Claude Code and Grok, and `/new` for Codex and OpenCode. The runner sends a work order only to a session that it has proven clear. The event log has `transcript-saved`, `session-cleared` and, when the proof fails, `session-clear-failed` and then a `session-cleared` with the value `restart`.
- The runner moves the main clone to the newest main before each work order. No prompt does it.
- The runner never ends, removes or restarts a session. It never stops the server of herdr-core. It writes to a terminal only when the label `ad=agent-director` is on it. A person also never ends, removes or restarts a session of the runner while the runner runs.
- A harness that logs in with an API key does not run. The runner checks the login kind of each harness, and it starts each session without the key variables.
- When the terminal of a slot ends or is gone, the runner opens a new terminal with the same name and writes its address to the state file. An open run stays open. The event log has `session-lost` with the reason that herdr-core gives. A new terminal gets a harness only when a shell is in the foreground. The runner waits up to 15 seconds for the shell. It ends a program only when it is a known harness.
