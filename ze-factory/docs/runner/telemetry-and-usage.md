# Runner: telemetry, trace note and usage

Package: `ze-factory/domain/director`. It does the trace note, the usage of a run and the telemetry self-check, as steps of the finish of a run. `ze-factory/adapters/telemetry` holds the OTel report and the usage reader of the runner. The OTel setup lives in `ze-factory/adapters/otel-setup` (`@better-effect/zf-otel-setup`). Its collector sends the traces of the service `zf-director` to their own file with no filter, and to the local viewer when `pnpm setup-otel --viewer` installed it. A viewer that is down gives `SKIP` in the telemetry check, so it never stops a start.

## The trace note: one note for each run

- Before the runner posts a trace note, it looks for a `trace` marker with the run id on the item. When it exists, the runner posts none.
- The slot record of a run in the state file holds `timing`. An older runner refuses a state file that holds `timing`. A downgrade of the runner needs a state file from before the change.
- The first line also holds the times of the run and the class of a failure. `ai-sdlc/common-knowledge/tracker/markers.md` names the fields.
- The class of a failure comes from the cause (`traceClassOf` in `ze-factory/contracts/model/src/trace-class.ts`). A cause that a word of the runner names gets the class of that word. A cause that the model wrote in its own result, on a run with the outcome `failed` or `blocked`, gets the class `model-reported`. The runner marks such a cause when it reads the result (`modelCause` of the ending in `ze-factory/domain/director/src/finish-act.ts`). A model cause that names a failure class of `ai-sdlc/common-knowledge/failures/failure-classes.md` on a `failed` or `blocked` run keeps that class. The model text never matches a word or a prefix of the runner.
- The class `unrecognized` is kept for what `ai-sdlc/common-knowledge/failures/failure-classes.md` defines: a failed read that no class names. A failed run whose cause the runner did not write and that has no cause text also gets `unrecognized`.
- The closed list of classes: the failure classes of `ai-sdlc/common-knowledge/failures/failure-classes.md`, then `ownership-lost`, `setup-named`, `gate-refused`, `model-result-invalid`, `harness-exited`, `session-stuck`, `runner-fault`, `lease-expired`, `model-reported`, `stopped-by-person`, `cap-stop`, `runner-stop`, `needs-person` and `none`. The class `cap-stop` is for a run that the bound of the drain after a cap cut (`ze-factory/docs/runner/sessions.md`). The class `runner-stop` is for a run that the runner stopped for its own update, a breaker or its own error.

## The self-check

- `self-check`: `node --conditions=@better-effect/source <root of the main clone>/ze-factory/apps/worker-report/src/main.ts --self` The runner runs it in the worktree of a run, from its root, before the release. Never in the main clone or in a scratch worktree. A run with no worktree skips it, and the trace note says `self-check: no worktree`. It prints `clean` and ends with 0, or it prints the files that are not committed and the count of commits that are not pushed, and ends with 1. A commit that only a branch `wip/<issue>` of the remote holds counts as not pushed, because that push hands nothing off (`UNPUSHED_COUNT` in `ze-factory/apps/worker-report/src/git-facts.ts`, WRT-05). With `--tracked-only` it ignores files that git does not track. The runner adds that flag for a run in a review stage (`red-review`, `code-review`), so a scratch note in a review worktree does not block a verdict.

## The usage of a run

- The runner reads the usage of a run once, when it posts the trace. It reads no usage when the run sent no prompt: the trace then holds 0 and `usage=no-session`.
- The cost is computed for each request from `ze-factory/support/pricing/prices.json`, with the long-context rates for a request over the threshold. A cost that the harness reports is not used.
- A run that is started with a family name (`haiku`) is `unpriced` when one request of that family has no price row. Claude Code sends a quota check with `claude-haiku-4-5` in each session, so the table holds that model too.
- Grok reports one usage record for a turn. The record sums every request of the turn, and it names how many (`modelCalls`). The runner cannot see the prompt size of each request. For the long-context rule it uses the average prompt of the turn: the input and cached tokens divided by the count of requests. The rates it picks apply to all counts of the turn. A turn whose requests are partly over the limit is priced too low or too high by this rule. A record with no count, or with a count under 2, counts as one request. The other harnesses report each request apart.
- Claude reports its cache writes apart from the fresh input. The runner prices a cache write at the 5-minute cache-write rate of the row (`cacheWrite`). A row with no `cacheWrite` prices it as fresh input. A cache write of 1 hour costs more, so the runner under-prices it.
- `tokens-in` holds the fresh input and the cache writes. The cache writes are part of the input count of the harness.
- OpenCode stays at `tokens: 'none'`. Its token mapping is not verified against a recorded row.
- A model of a run with no row adds its tokens to the line `unpriced:` of the trace and no cost. The run holds `cost=unpriced` only when the model of its own slot has no row. A start allows that only with `--allow-unpriced`.
- When the telemetry has no data yet, the runner posts the trace with `unknown`, frees the slot, and reads again every 30 seconds for 3 minutes. When the data comes, it edits the first line of the trace.
- The late fill stops when the runner stops. A restart loses it. The trace then keeps `unknown`.
- A reported usage is read once more after the late window (`TELEMETRY_STALE_MS`), because the telemetry can grow after the first read. The runner logs `trace-usage-reread` with the field `grew`. When the token counts grew, it edits the first line of the trace.
- The end line counts the traces that still hold `unknown` in `usage-unknown`.
- Package: `ze-factory/support/pricing` holds the price table and the cost function.

## The usage window and the action `read-usage`

- The runner takes the counts of a run from the telemetry report for the window of the run. `tokens` is the sum of `tokens-in`, `tokens-cached` and `tokens-out`.
- A single-job pass is priced the same way, with the window of its pass. A job order asks the model for no usage: the runner writes the tokens and the cost of the pass in its trace.
- `read-usage`: `node --conditions=@better-effect/source ze-factory/adapters/telemetry/src/main.ts --process-folder ai-sdlc --process-entry AGENTS.md --jobs-folder ze-factory/jobs --window <minutes> --hung-tool <minutes> --hung-model <minutes> --all --json` The runner calls the report this way (`otelArgs` in `ze-factory/adapters/telemetry/src/director-reader.ts`), for all slots at once. The window is the age of the oldest run that it reads, at least the minimum. A session row holds `counts.tokensIn`, `counts.tokensCached`, `counts.tokensOut` and `counts.cost`, and the models with no price (`unpriced`). The cost comes from the report, which prices the tokens with the table of `ze-factory/support/pricing`. For one run, the runner sums the session rows of its slot in the window of the run. A kept session holds the earlier runs of the slot too, and a wider window adds their tokens to yours.

## What the runner writes into a trace note

- A run posts one trace note. A run with the outcome `idle` posts none.
- The first line holds the agent id, the model, the run id, the outcome of the run, the number of places off the path, the tokens and the cost, then the issue, the stage, the round, the harness, the times of the run and the class of a failure. The run id is made as `ze-factory/docs/runner/claims.md` says in the section "Runs: the run id and the beat". The fields are in `ai-sdlc/common-knowledge/tracker/markers.md`.
- The runner writes the times of the run. A model writes none of them.
- Then one line `read:` with the paths of `trace.read`, in order.
- Then one line `steps:` with each step of the claim and its seconds, in order.
- Then one line for each entry of `trace.offPath`: the kind (`guess`, `search` or `stop`), the file, and what was missing.
- A `retry` line records the attempts of one operation, as the failure classes say (`ai-sdlc/common-knowledge/failures/failure-classes.md`). It is no place off the path.

## The trace note: the ending lines

- A line `summary: <text>` follows the first line when the ending has a summary, for example the hand-off text of the model. The runner folds the white space of the text and cuts it at 500 characters with the mark `[cut]`.
- A runner ending after a valid result keeps the line `read:` and the places off the path.
- When the tracker refuses the trace note, the runner keeps the text in the run folder as `trace-unposted.md` and logs the event `trace-unposted`. A later finish of the run posts it. The report counts these runs.
- A no-write ending (the tracker cannot be read) tries the trace note once.
- With the config key `finishTail.detach` on, the usage read and the post of the trace note run in a tail task after the slot is free. The usage window still ends when the slot is freed, so the tokens of the next run of the slot stay out. The section "The detached tail" of `ze-factory/docs/runner/effects-and-writes.md` gives the rules.
- The whole body of the trace note is at most 60000 characters, under the 65536 that GitHub takes. When the lists are too long, the runner cuts the `read:` list and the off-path lines first, and it adds the line `[cut <n> entries]`. The first line, the self-check line and the summary line stay. When the other lines are still too long, the body is cut by characters and ends with `[cut]`.
- With the config key `wipPush` on, the note on the item has only its first line and the line that names the wip branch and the sha. The whole note is `trace.md` in that commit. The section "The wip branch" of `ze-factory/docs/runner/effects-and-writes.md` has the rule.
- The self-check can fail in three ways: it cannot spawn, it exits with a code and prints no line of its report, or it prints a report. Only a report counts as `not clean`. The other two end the run as `failed` with the cause `self-check-failed`, with no follow-up round.
- The class of a failure that the model wrote on a paused run is `needs-person`. A PR cap stop has the class `cap-stop`. A pull head in a fork has the class `needs-person`.

## The trace note: scenarios

| Step | Scenario                             | Kind | End state                                               |
| ---- | ------------------------------------ | ---- | ------------------------------------------------------- |
| E10  | the trace post fails                 | X    | `trace-unposted.md`, the event, a later finish posts it |
| E10  | the presence read fails              | X    | no post, the text is kept                               |
| E10  | a no-write ending                    | X    | one try                                                 |
| E10  | a runner ending after a valid result | V    | `read:` and the places off the path are kept            |
| E10  | a hand-off in the summary            | V    | the line `summary:`                                     |
| E10  | restart of a stored ending           | X    | the same class, from `ending.json`                      |
| E10  | job trace edit fails                 | X    | a new comment, the later passes keep it                 |

## The old telemetry files

- The daily check looks at the telemetry folder of the machine: `BE_OTEL_HOME`, else `~/.better-effect/otel`. It counts the rotated files of the collector that are older than seven days (`ze-factory/adapters/otel-setup/src/telemetry-files.ts`). A rotated file has the name `<logs|metrics|traces|director-traces>-<time>-<reason>.jsonl`. The age comes from the time in the name and from the change time of the file: the newer of the two counts.
- When there are such files, the event `telemetry-files-old` gives the folder, the number, the bytes, the oldest day, the first ten names, how many files were removed and could not be removed, and how many could not be read (`unread`). One line in the contribute log says the same in short. A folder that cannot be read, or files that cannot be read when no old one was found, give the event `telemetry-files-unread`. With no such file, or no folder, nothing is said. A telemetry folder that is a link is not followed, and nothing is said about it.
- The key `otel.removeFilesAfterDays` is the age in days after which the daily check removes such a file. It is 0 by default and in the repository file, and then no file is removed. A person decides on the removal and sets it. The smallest limit is seven days, the time that the collector itself keeps files. A link, a folder, a file with another name and the files that the collector writes now are never removed (OTF-01 to OTF-06).
