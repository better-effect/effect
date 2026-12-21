# Runner: sessions and slots

Package: `ze-factory/domain/sessions`. It does the slots, the terminals, the sessions, the start of a harness in the place of an order and the end of it after the order. Each harness package names its own start words and exit keys: `ze-factory/harnesses/claude`, `ze-factory/harnesses/codex`, `ze-factory/harnesses/grok` and `ze-factory/harnesses/opencode`.

## Slots, terminals and one harness for each order

- The runner makes one lasting terminal for each slot of its machine. The terminal has the name of the slot. It starts in the root of the main clone and never closes. The terminal holds a shell between two orders.
- Each order gets its own harness process. The runner starts it when the order starts, in the place of the order, and ends it when the order is over. The runner never sends a clear command and never reuses a harness for a second order.
- The place of an order is a folder that the director prepares. For an order with a worktree it is that worktree. For an order with no worktree it is the room of "Runner: worktrees". `placeFor` in `ze-factory/domain/director/src/wiring-place.ts` builds the place: the root and the writable folders.
- The writable folders of a worktree order are: the worktree, the run folder, `objects`, `refs` and `logs` of the git common folder, the git folder of the worktree itself, the nx cache of the main clone and the scratch root of the run. The git folder of the worktree comes from the `gitdir:` line of the file `.git` in the worktree. The writable folders of a room order are the run folder, the nx cache and the scratch root.
- `placeFor` refuses the start, and logs `place-refused` with the reason, when a path is relative, when a writable folder is the root of the main clone or the git common folder or contains either of them (so a parent folder is refused too), or when the `.git` file of the worktree cannot be read. The worker can write that `.git` file, so the runner does not trust it. It resolves a relative `gitdir:` line against the worktree, and it refuses the place unless the result is directly under `<common folder>/worktrees/`. A refused place never starts a harness.
- The runner starts the harness with a neutral launcher line: `/bin/sh -c 'cd "$1" && shift && exec "$@"' ad-start '<root>' '<binary>' <words>`. The shell of the slot does not change its folder. The environment line that the runner types before the launcher still reaches the harness, because `exec` keeps the environment of the shell. The runner quotes every word of the line for the shell of the slot, for a path with a space, a single quote or a dollar sign, in posix shells and in fish.
- The place has a flag `confine`. A work order gets `confine: true` only when the config key `sandboxWorkOrders` is `true`. The key is off by default. A job order (sweep, polish, watch, heal) gets `confine: false`, because a job needs the network, `gh` and a push, and a room has no writable git folder. With `confine: false` a harness adds no sandbox word and no `--add-dir` word, and it still starts in the room as its working root. Codex then starts with `-C <root> --dangerously-bypass-approvals-and-sandbox` in place of `--sandbox`, `--ask-for-approval` and `--add-dir`. Grok starts with `--cwd <root>` and no `--sandbox`, for both values. Claude Code gets no `--add-dir`. OpenCode is the same for both values. The kit case 26 checks this.
- The sandbox for work orders is off by default (`sandboxWorkOrders: false` in `ze-factory/config/ze-factory.json`). Under Codex `--sandbox workspace-write` a worker could not run its tests, because the pnpm request to the registry failed with the network off. The test server of rstest could not listen on `::1:3000` (`EPERM`), and a local test with the documented network key did not lift that refusal. To turn the sandbox on, set `"sandboxWorkOrders": true` in the config file. The key must be a boolean, and any other value is a `UsageError`. A job order is never confined. With `confine: false` the place still gives the working root, so the harness starts in the worktree or room. The working folder is the protection that is always on.
- With `confine: true`, only Codex confines its writes to the writable folders. Claude Code gets the folders as `--add-dir`. OpenCode gets the root and `--standalone`. The plugin states which of these it does: `session.sandbox`. Codex is the only harness with a write sandbox today.
- Grok has no usable write sandbox for our folders. `grok --help` names only `--sandbox enabled` and `--sandbox disabled`, and no profile takes extra writable folders. A start with `--sandbox enabled --add-dir <run folder>` ended at once with `sandbox profile 'workspace' doesn't let the session write there`. So Grok declares `sandbox: 'none'` and starts as `grok -m <model> --always-approve --cwd <root>`. The working folder is its only protection, as for Claude Code and OpenCode.
- Before the end, the runner saves the whole transcript of the run to `transcript.txt` in the run folder. A failed save does not stop the end. The event log has `transcript-saved`.
- The runner ends a harness only by its own exit keys, typed into the terminal of the slot. It proves the end through the session host: the agent of the terminal is gone and the shell is in the foreground again. It tries the exit keys at most two times. The event log has `session-ended` with the value `exit-keys`, `already-gone` or `terminal-gone`.
- A harness that does not end gives `session-end-failed` with the reason. The slot goes to `needs-person`, the worktree or room stays, and no check or removal runs. The runner never kills the process, never signals it by a pid and never removes or restarts the terminal. A program that the runner does not know as a harness stays too, with `session-end-skipped`. An answer of the core that is missing or late gives `session-end-deferred`, and the runner asks again later.
- A pending change of the answer is applied after every end that frees the slot, also when the terminal is gone.
- The finish of an order ends the harness first, then it runs the checks of the worktree and then it removes the worktree or the room. A stop and a job do the same. A harness that stays in a worktree is a reason to keep it.
- A free slot has a shell and no harness. The claim step takes "no harness" as free only when the call of the session host answered and the terminal is proven to hold an idle shell. A failed call, a busy shell (a pager or a leftover program) or an unknown foreground means the slot is not free and nothing is claimed. A call that fails with no answer leaves the slot as it is and logs one warning for the slot until the host answers again. A terminal that the host no longer knows (`not_found` or `finished`) sets the session of the slot to `not-started` and logs `free-slot-terminal-gone` once. The free-slot step then opens the terminal again through the usual start retry. A new harness starts only when a shell is in the foreground. The runner waits up to 15 seconds for the shell. A start gets two tries for each order. The second try may follow the first at once. A third try waits, and the order fails with `session-not-ready` after five minutes. A harness that exits at once after its line is typed is the exception: see the rule `start-exited` below. A new order on the same slot starts at once.
- The runner moves the main clone to the newest main before each work order. No prompt does it.
- The runner never removes or restarts a terminal. It never stops the server of herdr-core. It writes to a terminal only when the label `ad=agent-director` is on it. A person also never ends, removes or restarts a session of the runner while the runner runs.
- A harness that logs in with an API key does not run. The runner checks the login kind of each harness, and it starts each session without the key variables.
- The runner sends a work order only to a harness that it has proven to run the model of the order. When the proof stays missing for five minutes, the run fails with `session-not-ready` and the claim is released.
- A slot in the state `needs-person` stays in it until a person acts. A restart never sets it to `cleared`. A restart of a `needs-person` slot with no run starts its session again, as the go of the person. A `needs-person` slot with a run keeps its harness, gets no exit keys and is reported as `needs-person` with the reason `the slot waits for a person`.
- When the terminal of a slot ends or is gone, the runner opens a new terminal with the same name and writes its address to the state file. An open run stays open. The event log has `session-lost` with the reason that herdr-core gives. The runner waits up to 15 seconds for the shell. It ends a program only when it is a known harness, by its exit keys.
- The runner adds no dialog that accepts a trust or approval prompt of a harness in a new folder. A start that ends on a screen with text that the runner does not know, or that does not confirm the model, ends the order with `start-needs-person`. A start that ends on a blank screen (every read of the screen failed or gave no text) is no case for a person: the order uses its second start try, and ends with `session-not-ready` when that try fails too. The runner saves the screen in the run folder as `start-screen.txt`, sets the slot to `needs-person` and releases the claim once. The issue gets the usual cooldown, so the claim step does not take it again in a loop. The slot stays in `needs-person` when the run ends, until a person acts.
- A harness that exits at once with its own error text is no case for a person and no case for a second try. After the launcher line is typed, the runner polls the terminal. When no harness process is there and the foreground is an idle shell, it reads the screen once. The lines after the last echo of the launcher line are the output of the harness, and the last non-blank line is the prompt of the shell, so it does not count. When the output has text, the same words would fail the same way. The runner saves the screen as `start-screen.txt`, ends the order as `failed` with the cause `start-exited` and with the first non-blank output line as the reason (trimmed, at most 300 characters), and releases the claim once. The issue gets the usual cooldown. The terminal is healthy, so the slot stays usable for the next order and is not set to `needs-person`. When nothing was printed, the order keeps the second start try and ends with `session-not-ready` when that try fails too. The `run-ended` event carries the reason.

## What a harness plugin states

- The contract is `HarnessPlugin` in `ze-factory/contracts/harness`. The runner holds no harness name. It asks the plugin.
- `install.binary` is the program that the runner looks up and starts. The binary can differ from the id of the plugin. The install check runs `<binary> --version`. A machine where only the id is on the path has no install. The start command always begins with the binary.
- `usage.processNames` lists the names that a running session shows as its process in a terminal. The runner maps a process in a terminal to a plugin with these names and with the binary. It reuses the list that the usage report already reads, so a name lives in one place.
- No two plugins of the registry may list the same binary or process name. The kit case `HC-registry-01` fails the registry when two plugins do. Case 22 fails a plugin with a blank binary or a process name listed twice. Case 21 fails a plugin with no process name.
- `session.startCommand` takes the model, the slot and a place with a required root, writable folders and the flag `confine`. It gives the start words of the harness. A word that holds a path is one word, also when the path has a space. A relative path adds no word. Cases 23 to 26 of the kit check this.
- `session.exitKeys` lists the keys that end the harness, one list for each try. The runner types them and proves the end. The kit case 9 fails a plugin with empty exit keys.
- The plugin has no clear command and no clear proof. The contract keeps no screen words of an earlier task.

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
