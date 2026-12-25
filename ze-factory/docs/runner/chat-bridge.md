# The chat bridge

The chat bridge joins a team chat to one Claude session, the desk session. The owner starts it by hand with `pnpm chat-bridge`. The package is `ze-factory/apps/tap-bridge`. The runner does not start the bridge, does not wait for it and does not read its files. A runner session never runs its hook.

## What it connects

- The desk channel. A message of the owner goes to the terminal `tap-desk`. Each text and each tool line of the desk session goes back to the channel. A message of another author is dropped and counted.
- The status channel. It gets one message for each issue whose stage, wait or state changed, and one for each ended run.
- The runners channel. It gets a line when a worker terminal of this computer connects, disconnects or changes its task.

## The loops

- The desk loop posts the replies of the spool, checks the desk session when the check is due, and reads the new messages of the channel. It does this every `pollSeconds`. With `wakeOnReply` a new file in the spool wakes it at once.
- A failed post stops the read of the channel in that pass. The bridge posts with the login of the owner. An own message with no known id would go to the desk session as a message of the owner.
- The status loop makes two GitHub reads every `statusSeconds`: the last 100 events and the last 100 comments. With `conditionalReads` each read sends the tag of the last answer. GitHub does not count an answer 304 against the limit.
- The runners loop lists the terminals every `runnersSeconds`. The list holds the labels, so one call of the session host is enough. It posts a change when two reads agree.
- With `parallelFeeds` the three loops run side by side, and a slow or failed feed does not hold the desk. When it is false, the feeds run in the pass of the desk.
- A feed with no channel makes no read.

## The files

- The home is the folder `tap-bridge` in the home of the director. It holds the config, the token, the state, the spool and the files of the desk session. The files with a token are for the owner only.
- The bridge does not read `events.jsonl` or `state.json` of the runner. A restart of the runner does not stop a feed. The runners channel shows the terminals that change.
- `state.json` of the bridge holds how far each loop came. One writer saves it, and each loop changes only its own part.
- The hook of the desk session (`src/hook-main.ts`) writes one small file in the spool at the end of a turn and after each tool call. It prints nothing, so it adds no tokens. With `asyncToolHook` the hook after a tool call does not hold the turn.
- The bridge reads only the new bytes of the transcript. It reads the whole file when it does not know the place.

## After a failure

- Each loop waits `failureBaseSeconds` after a failure, then twice as long each time, up to `failureMaxSeconds`. A good pass sets the wait back. The same failure is written to the log one time.
- A post that failed is sent again with the same key, so the chat can drop a double. The status feed sends only the parts that are left, and does not read GitHub before they are posted.
- All loops share one token. A renewal runs one time for all of them. After an answer 401 the bridge first reads the token file, so a new `pnpm chat-bridge sign-in` in another terminal ends the fault with no restart.
- A refused refresh token is not sent again. The log then says that a sign-in is needed.
- After an answer 400 or 404 to a call in a known session of the chat server, the bridge starts a new session and sends the call once more.
- The bridge looks at the desk session every `deskCheckSeconds` and before each message. When the terminal is gone, or shows a shell in three checks, the bridge starts the session again and continues its last conversation. A message of the chat never goes to a shell. When the terminal runs another program, the bridge leaves it alone.
- When more than 100 events came since the last read, the status channel says that some changes are not shown.

## The config keys

The section `chatBridge` of `ze-factory/config/ze-factory.json` holds them. The bridge reads them at its start. An absent key takes its default. A wrong value stops the start.

| Key                                       | Default | What it sets                                                                                            |
| ----------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------- |
| `pollSeconds`                             | 3       | The time between two reads of the desk channel.                                                         |
| `failureBaseSeconds`, `failureMaxSeconds` | 3, 60   | The first and the longest wait after a failure. 15 and 15 give the old fixed wait.                      |
| `statusSeconds`                           | 30      | The time between two reads of GitHub.                                                                   |
| `runnersSeconds`                          | 10      | The time between two lists of the terminals.                                                            |
| `deskCheckSeconds`                        | 60      | The time between two checks of the desk session. 0 turns off the check and the new start, as before.    |
| `wakeOnReply`                             | true    | A new reply wakes the desk loop. False waits for the next poll, as before.                              |
| `parallelFeeds`                           | true    | The feeds run beside the desk. False runs them after each pass of the desk, as before.                  |
| `conditionalReads`                        | true    | The GitHub reads send the tag of the last answer. False makes plain reads, as before.                   |
| `asyncToolHook`                           | true    | The hook after a tool call runs in the background. False holds the turn until the hook ends, as before. |
