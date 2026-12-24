# Runner: effects, writes and failures

Package: `ze-factory/domain/effects`. It does the result file, the effects, the write of each effect, the ownership check before an effect and the retry of a failed call. The finish of a run (the section "Runs: finish once") is in `ze-factory/domain/director`.

## Runs: finish once

- The finish of a run is a list of steps in a fixed order. Each step reads its receipt first and skips when the receipt exists. So a second finish of the same run, for example after a crash of the runner, does each step at most once.

1. Read the newest `claim` or `released` marker of the item, and skip a stray `released` marker. When it is not the claim of the run and no `released` marker with the run id exists, the outcome is `ownership-lost`.
2. Run the `self-check` of `ze-factory/docs/runner/telemetry-and-usage.md` in the worktree of the run first, as the line after this list says: the check comes before the release, never after it. Then release, when the outcome releases. Skip when a `released` marker with the run id is on the item.
3. Remove the worktree, when the outcome removes it. Skip when `vcs:list-worktrees` does not list its path. Skip when `vcs:read-worktree-run` prints another run id. When it prints nothing, the worktree is the run's only when the state of the runner records that the run made it at that path. Skip as `ze-factory/docs/runner/worktrees.md` says for a process or uncommitted edits.
4. Post the trace note with the run id and the outcome. Skip when a `trace` marker with the run id is on the item. The trace note is the last receipt: it proves that steps 2 and 3 are done.
5. Free the slot. The harness of the run ended by its exit keys before step 3, as `ze-factory/docs/runner/sessions.md` says. When it did not end, the worktree stays and the slot needs a person.

### The session ends beside the effects

- No follow-up goes to a session after its claim is released: a refusal after the release ends the run. So when the effects release the claim, the runner ends the session at once, beside the effects that are left and the checks of the close (`withEarlyEnd` in `ze-factory/domain/director/src/finish-end-session.ts`). The close waits for that end and does not end the session again. An early end that fails is tried again by the close.
- Before the release the session is never ended early, because a refused effect sends a new round to it. A stop now starts no early end.
- The slot is free only when the finish is recorded. So a finish that fails is never lost.
- The self-check and the count of the commits that are not pushed run at the same time. The checks before a worktree removal also run at the same time, and the first reason in the old order is the one that is named.

### The detached tail

- The config key `finishTail.detach` turns on the detached tail. The code default is off: then the steps run in the order above, all inside the slot. The repository config `ze-factory/config/ze-factory.json` turns it on. The reader is `ze-factory/apps/cli/src/cli-config-tail.ts`.
- With the tail on, the slot is free after step 3. Steps 4 and the log of `run-ended` go on in a tail task. The tail is keyed by the run id (`tail:<run id>`), not by the slot. The code is `ze-factory/domain/director/src/finish-tail.ts`.
- These steps stay in the slot, before the free. The effects decide the outcome. The claim release and the label swap must land before another slot reads the item. The transcript capture and the end of the harness need the session, and the next run of the slot needs the same terminal. The worktree removal stays too, because the next run may reuse the room or the branch. The gates stay in the slot.
- These steps move to the tail. The usage read, the check for a TRACE on the item, the post of the TRACE or the file `trace-unposted.md`, the start of the usage fill and of the usage re-read, the event `run-ended` and the summary line.
- The runner detaches a run only when the run is released, has no TRACE yet, is not paused, has a write, and no stop or drain is on. Each other run keeps the TRACE inside the slot, because the TRACE is its only receipt.
- Before the free, the runner writes `trace-pending.md` and `tail.json` in the run folder. The run folder is the durable record: it is keyed by the run id, and the slot gets a new run at once. When the write fails, the runner logs `tail-unwritten` and posts the TRACE inside the slot.
- The tail never writes the state of the runner, so it cannot touch the next run of the slot. It renames `tail.json` to `tail-done.json` before it logs `run-ended`. So a crash loses at most one event and never logs it twice.
- The events are `tail-started` (the run id and the issue) and `tail-ended` (the run id, `posted`, `recovered`, `usageMs`, `postMs` and `totalMs`). A step that throws logs `tail-step-failed` with the step name. The tail goes on, and the slot is not touched.
- The tail is not a worker task. The claim loop does not wait for it. One key starts one task only.
- A drain waits for the tails within the bound of the end of the runner (30 seconds), then aborts them. A stop now aborts them at once. An aborted tail keeps `tail.json`.
- At the next start, the runner scans the run folders once (`ze-factory/domain/director/src/tail-recover.ts`). It finishes each `tail.json` whose run is not live and whose key is not running. It posts `trace-pending.md` only when the `run-id` file names the run, the text is the TRACE of the run, the item holds the claim of the run and no TRACE of the run. Else it renames the record to `tail-bad.json` and logs `tail-refused` or `tail-unreadable`. A recovered tail logs `run-ended` with no tokens. The event `tails-recovered` gives the count.

- The self-check runs in the worktree of the run, before the release and before a removal. A scratch worktree is no worktree of the run: its throwaway edits are never `clean`. A run with no worktree, or with only a scratch worktree, skips the self-check, and the trace note says `self-check: no worktree`. Never run it in the main clone. The reasons `done` and `handoff` need `clean`: the session commits and the runner pushes first. A result with `done` or `handoff` and a worktree that is not clean is refused, and the model gets a follow-up to commit its work and keep the effect `push` in the result. The follow-up says that the model never runs `git push`: the runner pushes. This holds for each hand-off forward, to a review stage or to merge, also when the result moves the stage label. For each other outcome, the trace note names the files that are not committed and the commits that are not pushed.
- The clean check comes before the first effect, never after a label moved. Before the effects start, the runner runs the self-check for each result whose release needs `clean` and whose run has a worktree. This holds for each row, whether the row releases before the swap or after it. When the tree is not clean, the runner refuses the result with the follow-up, writes no effect, leaves the label as it is and holds the claim. The code is `cleanBefore` in `ze-factory/domain/director/src/finish-clean.ts`. The check at the release stays as a second guard.
- A push effect that still waits pushes the local commits, so `commits not pushed` does not refuse the result before that push. Files that are not committed, and a git operation in progress, refuse it.
- A review worktree is detached: it has no branch, so nothing can be pushed from it. For a run in `red-review` or `code-review`, the self-check runs with `--tracked-only`. Only changed tracked files and commits that are not pushed make the tree not clean. An untracked scratch note does not block a verdict. The follow-up for a detached worktree does not say commit and push. It says that nothing can be pushed from the review worktree, and it names the changed paths to remove.
- Two exceptions. First, a plan-gap hand-off: a swap to `plan` by the row `red-to-plan`, `green-plan-gap` or `lint-plan-gap`, or a result with a comment of the marker `plan-gap` or `lint-plan-gap`. The unfinished files of such a run are real, so the runner releases the claim without the clean check, and it keeps the worktree: it removes the worktree only when the worktree is clean and its commits are pushed. A plan gap carries no `push` effect: a plan-gap hand-off with a `push` effect is refused at the intake with a follow-up, and the gates do not run for it. The trace note names the worktree and the count of files that are not committed in the line `worktree kept: <path> (<n> files are not committed)`, or `commits are not pushed`. A move back to `plan` by another row, such as a verdict move, needs a clean tree like any other `done` or `handoff` result. The helper is `planGapHandoff` in `ze-factory/domain/effects/src/plan-gap-handoff.ts`, and the check is `dirtyHandoff` in `ze-factory/domain/director/src/finish-clean.ts`.
- Second, a dispute hand-off: a swap by the row `green-dispute` with no `push` effect. The commits stay in the worktree and the worktree is kept. Before the release the stage `disputePatch` (`ze-factory/domain/director/src/finish-dispute-patch.ts`) saves the commits that the remote does not hold as `dispute-<12 sha>.patch` in the run folder, and the trace names the file and the two shas. A diff that cannot be read writes no patch and does not stop the release. A dispute with a `push` effect keeps the normal rule.
- A result with the outcome `blocked`, `paused` or `failed` and a waiting `push` is refused at the intake with the follow-up `a <outcome> result has no push: remove it; the worktree is kept`, and no gate runs. The gates run only for the outcomes `handed-off` and `completed`. A blocked run commits its work in the worktree and the runner keeps it. A `push` that an earlier round already did stays in the list.
- The self-check prints its report on stderr when it fails. The runner reads stdout and stderr, and it takes only the lines of the report with these shapes: `worker-report: <note>` for a fault such as an unreadable worktree, `  git: <fault>`, `  commits not pushed: <n>`, `  files not committed: <n>` and, directly below that line, `    <path>`. A node warning, a stack line or any other text is no reason. The trace line `self-check: not clean:` holds these reasons. A failed check that prints no such line gives the line `the self-check exited <code> and printed nothing`, and that result blocks the release.
- A crash between step 3 and step 4 leaves the worktree removed and no trace note. The second finish skips the release, skips the removal because the path is not listed or holds another run id, and posts the trace note once.

## Failed reads: a check whose read fails

- A check whose read fails counts as a check that failed. Before a claim, the line is a rejected candidate: take the next line of the pick list. During a step, stop the step, and follow the recovery of the class of the read.

## Rules that need no network come first

- After the intake and before the first read of the tracker or the remote, the finish checks the rules that need only the result and the work order: the workflow, the stage, the target of the swap and the `verification` text (`resultRules` in `ze-factory/domain/director/src/finish-rules.ts`). A refusal here sends the follow-up at once and makes no call. A PR cap that is reached keeps its own end.

## Ownership before each write

- A run that holds a claim on an item needs its ownership before each effect of its result file. The runner checks it before each effect: with a fresh read (`ownershipGate` in `ze-factory/domain/effects/src/effect-own.ts`), or with a proof that is still good (the margin rule below). It checks it once more just before each attempt of the write (`ownerNow` in `ze-factory/domain/effects/src/effect-recheck.ts`), because a wait for a rate limit or for a retry can be longer than a takeover. The first attempt may use a fresh gate that is at most 10 seconds old. A later attempt needs a good proof or a fresh gate, and an always-fresh effect needs a fresh gate. It checks it again when the retries of a write are used up. The trace note is the one write with no check: it changes no ownership.
- The check is one read: the comments of the item. The runner takes the newest `claim` or `released` marker, as the claim holder file defines it (`ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`).
- The margin rule (`ownerProven` in `ze-factory/domain/effects/src/owner-proof.ts`). Another run takes a claim only after its lease ends. So a check that saw the claim of the run needs no repeat while the lease has a margin. A proof is the last verified beat, or the last fresh gate of the same finish. It holds the time before its read and the end of the lease. When the beat takes the comments from the held snapshot, the proof has the time of that snapshot (`heldAt` of the tracker share), not the time of the beat. It is good when all of these are true:
  - It is at most 270 seconds old (one beat interval and one retry).
  - The lease has at least 8 minutes left (two beat intervals).
  - The lease did not lapse before or while the proof was made. The beat keeps this fact, because the lease end in the state is already renewed after a late beat. A lease counts as lapsed 60 seconds before its end, so a small clock difference between two machines does no harm. The end of the edit of the beat decides, not its read. After a lapse no gate and no beat gives a proof, until a beat in time reads the claim at least 30 seconds after the late one.
  - The beat of the run stands behind it (`standing` of the beat is `sound`): the beat runs, and its last read is not `unknown` or `lost`. A beat that withdraws its own proof also withdraws the proof of an older gate. A lost beat withdraws both before it sends `esc` or deletes the ref. A run with no beat has no proof.
  - The claim is not released.
  - The tracker budget is not used up, so a used-up budget still makes the finish wait.
- The runner always reads fresh before the release, after the release, and before each effect that moves the item or that can unblock or stop its PR: `push`, `swap-state-label`, `close-issue`, `queue-pr`, `enqueue-pr`, `update-branch`, `verdict-status`, `review`, `mark-pr-ready`, `convert-pr-to-draft` and `dismiss-review`.
- The first read of the item by the effects also shows its claim markers. When they do not name the run, or when that read fails, the runner makes a fresh gate before it goes on.
- Your ownership is verified when that newest marker has the run id of the run. A `released` marker with the run id that the run posted itself also counts: the release is done.
- Your ownership is lost when the newest marker names another run, or no run holds the item. A `released` marker with the reason `lease-expired` and the run id of the run also means lost: another run took the claim over. The outcome is `ownership-lost`, as the recovery of its class says.
- When the marker is the claim of the run, the runner also reads the claim refs (`tracker.claimRefs()`, which runs `ls-remote` through the hardened call of the git port, never through a plain git). When the ref of the claim is missing, it creates the ref again at the head of main. A failed ref read or a refused create changes nothing: the ref never decides the ownership.
- Your ownership is unknown when the read of the comments fails. The runner retries the read within the budget of its class. Until the read succeeds, it writes nothing on the item: no push, no marker, no beat, no label and no delete of a ref. A local commit in the own worktree is no write on the item.
  - A later read that succeeds decides. It shows the claim of the run: the runner goes on with the suspended effect, as a new attempt. It shows another owner: the outcome is `ownership-lost`, for good.
- The runner cannot close one window: the owner read and the write that follows it are two calls, and the tracker has no lock. Another run could take the claim over in between, after the lease ends. The window is one read. The lease and the claim marker make it rare, and the section "A result applied again" makes a second write of the same effect visible. It is a residual race, not a fault of a step.
- The budget of the read is used up and ownership is still unknown: the outcome is `failed` with no write on the item (`failed-no-write`). The worktree stays with its local commits. The runner tries the trace note once, because the tracker may not take it. When the tracker refuses the note, the runner keeps its text in the run folder as `trace-unposted.md`, logs the event `trace-unposted`, and a later finish of the run posts it. The lease ends, and a later run takes the claim over as an expired claim.
  - Before the lease of the claim has lapsed, a finish that ended with no write waits and tries again at the next tick, because the tracker may answer later. A stop now does not wait. When the lease has lapsed from the last verified beat, the claim has expired by itself: the run ends here, the runner logs the event `release-unknown-bound` with the lease time, and it writes nothing on the item.

## Failed reads: a sample

- Before a push, the read of the comments fails with a timeout. Ownership is unknown. No push occurs. The runner retries the read within its budget. The budget is used up: the outcome is `failed` with no write on the item. The run never pushes its commits.

## Outage breaker: the wait

- A run waits for the end of the cooldown only while it can keep its lease. When the breaker of the tracker scope that beats use is closed, beat as usual while you wait. When it is open, you cannot beat: wait only when the cooldown ends at least one beat interval before your lease ends (`limits:beat`).
- When you cannot wait, end the run with no write to the item. The outcome is `failed`: keep the worktree, and let the lease end. The count of your operation stays in the ledger of the host.

## Tracker retry wait

- A failed tracker call waits before the next try. The wait starts at 2 seconds, grows by 5 times for each try (2, 10, 50 and 250 seconds) and stops at the time of the breaker (`trackerWaitMs` in `ze-factory/contracts/model/src/retry-budget.ts`).
- A reply that names its own wait (`Retry-After` in seconds, or `x-ratelimit-reset` as an epoch time) sets the wait, up to the same ceiling.
- A 403 whose text names an abuse detection or a secondary rate limit is a rate limit, not a lost permission. It waits and tries again.
- A 422 whose text names a secondary rate limit or a submit that came too quickly is a rate limit too.
- A claim ref create that GitHub refuses with HTTP 422 `Reference already exists` gives `exists`. A ref delete that GitHub refuses with HTTP 422 `Reference does not exist` gives `gone`. The adapter reads the message in the gh error line or in the answer body (`githubClaimRefs` in `ze-factory/adapters/tracker-github/src/github-claim-refs.ts`). Any other 422 fails with its class, so a refused delete never counts as a gone ref. The good path makes no extra call.

## Tracker budget: the count and the conditional reads

- The event `gh-calls` of a tick has the calls of the tick, the total, `kinds` (the count per call shape, such as `issues.get`, `issues.comments`, `pulls.get`, `git.refs.post`, `graphql` or `issue.list`), `notModified` (the answers 304) and, when it is known, `remaining`, `limit` and `resetAt` of the REST `core` budget. When a GraphQL answer was read, `graphqlRemaining` gives the remaining points of the separate GraphQL budget. A key holds no number, no name and no body text (`ghKindOf` in `ze-factory/adapters/tracker-github/src/gh-kind.ts`).
- A REST read (`gh api` with GET, no `graphql`) asks with `--include`. The adapter keeps the ETag and the body of a 200 answer in an LRU memory of `ghBudget.cacheEntries` entries (`ze-factory/adapters/tracker-github/src/etag-memory.ts`). The next read of the same arguments sends `If-None-Match`. A 304 answer gives the kept body, though gh ends with code 1. GitHub does not count a 304 against the primary rate limit.
- A GraphQL call that is not paged asks with `--include` too, only to read its rate headers. The adapter gives back the body alone. A paged GraphQL call asks with no `--include`, because each page would print its own head.
- The comments of an item are read page by page (`per_page=100`, then `&page=2` and on), with no `--paginate`. Each page is its own conditional read with its own ETag. The read stops at the first page that is not full. So a long item answers 304 on every page that did not change.
- Other paged reads name `per_page=100`: the dependencies, and the reviews, the review comments, the commits, the check runs and the statuses of a pull. Such a read is kept only when it has one page that is not full. A paged read with no page size is not asked with `--include`.
- The `since` of a comments read steps down to 5 minutes, so that the same arguments come back. The adapter drops the rows that are older than the asked time, so the caller gets the same rows as before.
- A write keeps the kept entries. The next read still sends `If-None-Match`, and the server answers 200 with the new body when the write changed it. So a label write does not cost a full read of the comments. A write is never kept. A failed read drops its entry.
- A rate limit answer with `X-RateLimit-Remaining: 0` names the reset itself, so the pause needs no read of `rate_limit`.
- The adapter gives back the body of an answer asked with `--include`, but it keeps the wait of its head (`retryAfterOf` in `ze-factory/adapters/tracker-github/src/gh-answer.ts`). A `Retry-After` of a positive whole number of seconds sets the wait of the failure, for a REST read and for a GraphQL call. So a secondary rate limit with `Retry-After: 120` waits 120 seconds, not the default 60. With no `Retry-After`, an exhausted budget waits until the `X-RateLimit-Reset` of the head.

## Tracker budget: shared reads of a tick

- The director wraps its tracker port once (`shareTracker` in `ze-factory/domain/director/src/tracker-share.ts`). The wrapper keeps the answers of `issue`, `comments`, `dependencies`, `pull`, `pullComments` and `pullLabels`, keyed by the request.
- A reader that can use an answer of this tick asks through the shared view (`sharedOf(port)`). Two readers of the same request in one tick cause one call. A read that is still in flight is joined.
- The shared readers are the snapshot of a pick line, the snapshot of a work order with its linked issues and its input requests, the gather of the effects, and the read of the markers by the recovery at start.
- Each other read uses the plain view. It always calls the tracker, and its answer refreshes the shared entry. So the ownership gate, the beat, the claim, the release and every read-back never take a kept answer.
- A write through the wrapper drops the entries of its item when the write ends, also when it fails. The item is the number of the issue or the pull. An edit or a delete of a comment drops the item of that comment. A comment that the wrapper has not seen drops all entries. A create or a delete of a claim ref drops the item that the ref names. A write with no number, such as a new issue or a commit status, drops all entries.
- A read that was in flight when a write ended is not used after the write.
- Each tick starts with an empty share. An entry is also used only for `ghBudget.shareMs` (15 seconds) after its call started. A failed read is not kept. `shareMs: 0` turns the share off.

## Tracker budget: the held snapshot

- The items that the slots hold are read in one GraphQL query: one alias per item, with the issue, its labels, its assignees and its last 100 comments (`heldReader` in `ze-factory/adapters/tracker-github/src/held-items.ts`). The loop asks for it at the start of a tick, and once before the recovery at start (`refreshHeld` in `ze-factory/domain/director/src/tracker-share.ts`).
- The query asks the `totalCount` of the labels and the assignees of each item, and of the labels of each blocker. An item is left out of the snapshot when its labels or assignees are more than the query reads, have no count or have a null row. An item is left out too when an error of the answer is on it, inside it or above it, or has no path. The normal read gives a left-out item. The other items of the query stay. A blocker whose labels are cut drops only the blocker list of its item, so the blockers come from the normal read.
- The query runs at most every `ghBudget.heldEveryMs` (60 seconds), less one share time, so a snapshot is never older than `heldEveryMs` when it is used. A failed query waits a whole interval. `heldEveryMs: 0` turns it off.
- GitHub counts the cost of a query by its connections, not by its rows: 21 items ask for about 64 connections, so one query costs 1 point. At 60 seconds that is about 60 points an hour of the separate GraphQL budget. Even when each requested row counted, 21 items with 100 comments, 50 labels and 20 assignees would cost about 36 points, so at most about 2,200 points an hour; the measured `graphql` count of the `gh-calls` event shows the real number of queries.
- The snapshot answers `issue(n)` and `comments(n)` of the held view (`heldOf(port)`) up to `heldEveryMs` old, and of the shared view up to `ghBudget.shareMs` old. The plain view never takes it. So the ownership gate, the claim, the release and every read-back still read the tracker: the gate and the claim through a fresh GraphQL query (the section "Tracker budget: the GraphQL reads of a run"), the others through REST.
- An item with more than 100 comments gets no comment list from the snapshot: its comments come from REST, so an older claim marker is never lost. A failed query keeps no snapshot: the reads go to REST.
- The query asks `fullDatabaseId`, the id as BigInt text, not `databaseId`, a 32-bit Int in the schema. The adapter reads the text as a number only when the number holds it exactly (up to 2^53, `fullIDOf` in `ze-factory/adapters/tracker-github/src/graph-ids.ts`). A REST answer has the same limit, because the JSON parse gives a number. An id that is larger drops the comment list of its item, and its comments come from REST.
- A query that names an item that is gone gets a partial answer: GitHub answers the other aliases in `data`, names the missing one in `errors`, and gh ends with code 1. The adapter takes the `data` of such an answer (`partial` in `ze-factory/adapters/tracker-github/src/tracker-run.ts`), so one gone item does not fail the snapshot of all others.
- A write to an item drops its snapshot, like any shared entry. A write that ends while the query is in flight keeps its item out of that snapshot.
- The beat reads the markers through the held view (`docs/runner/claims.md`, the section "Runs: the run id and the beat"). The node id of each comment of the snapshot is kept. An edit of a comment whose node id is known goes through the GraphQL mutation `updateIssueComment`. When the mutation fails or its answer has no comment, the edit goes through REST. The edit is the same text, so a second edit changes nothing.

## Tracker budget: the GraphQL reads of a run

- The ownership gate before each effect, and before the release, reads the item in one fresh GraphQL query: the issue, its last 100 comments and its blockers (`freshComments` in `ze-factory/contracts/ports/src/fresh-items.ts`, used by `readOwner` in `ze-factory/domain/effects/src/effect-own.ts`). The query is sent for each fresh gate. A proof inside the margin rule sends none (the section "Ownership before each write"). It is never a kept answer, so it is as fresh as a REST read.
- The gate reads REST when the query fails, when the answer has no item, or when the item has more than 100 comments (`totalCount` above the page). So the gate always sees every marker, also a newer claim of another run.
- The answer of a fresh query also fills the shared view of this tick for the issue, the comments and the blockers of the item (`sharedItemsOf` in `ze-factory/domain/director/src/tracker-share-items.ts`). The gather of the effects that follows reads them there. The gate itself never takes a kept answer, so each effect that moves the item has its own fresh gate.
- The effects read the item once and carry it forward. A comment that the runner posted is added to the held item with the id and the URL of its receipt, and a label of the own issue is patched (`knownAfter` in `ze-factory/domain/effects/src/effect-known.ts`). A held item that is more than 60 seconds old when a comment lands is read again. A push, an edit of a body, a swap and a write to another issue also read again. A `swap-state-label` and a `close-issue` never use a carried item: the runner reads the item again before their check, and once more when the release took longer than 15 seconds (`knownBefore` and `youngOf`). So a stage label that a person moved during the finish stops the effect. This read may use the shared view, which is at most `ghBudget.shareMs` (15 seconds) old.
- The snapshot of a work order, the gather of the effects and the linked issues of an order first ask for a prefetch (`prefetchItems`): one query for the item with its blockers, and one query for all linked issues with their comments, one alias each. The prefetch skips items that the share already holds. A linked issue that is gone is left out of the answer and is read through REST, which gives its error row as before. A failed prefetch fails nothing: the reads go to REST.
- A pull request is read in one GraphQL query: the pull, its reviews with their review comments, its newest 100 commits and the check runs and statuses of its head (`graphFirstPull` in `ze-factory/adapters/tracker-github/src/pull-read.ts`). The answer is mapped to the same shapes as the six REST reads. When the query fails, or the reviews, the review comments of a review or the checks have more than 100 rows, or the head commit is not the head of the pull, the six REST reads run as before.
- The query may answer with data and with errors. An error on the pull, inside it or above it, or an error with no path, makes the answer partial, and the six REST reads run. A null check rollup next to such an error is not a head with no checks. A null check rollup with no error is a head with no checks. A null row in the checks, the reviews or the review comments also makes the answer partial, even when `totalCount` matches. So a failed or pending check is never dropped from the pull.
- The work model of a pull comes from the newest commit that is not a merge. The GraphQL query reads the newest 100 commits. The REST list of the commits of a pull stops at 250 commits; a list of 250 commits gives no work model, so an old commit is never taken for the newest (`cutCommits`).

## Tracker budget: the ETag memory across restarts

- The memory of the conditional reads is kept in the file `gh-etags.json` in the home of the director (`etagStore` in `ze-factory/adapters/tracker-github/src/etag-file.ts`). A new director loads it, so the first reads after a restart can answer 304.
- The file is written at most every `ghBudget.etagSaveMs` (60 seconds) when the memory changed, and once when the loop ends. It is written to a temporary file that then replaces the old one.
- The file holds at most `ghBudget.cacheEntries` entries: the key (the arguments of the gh call), the ETag and the body. A body over 256 KiB is not stored. A key or a tag that names an authorization, a token, a bearer, a secret or a password is never stored. No token is in the file.
- A missing, corrupt or foreign file is ignored, and the memory starts empty. `etagSaveMs: 0` turns the file off.

## Tracker budget: pacing

- The adapter reads `X-RateLimit-Limit`, `-Remaining`, `-Reset` and `-Resource` of each answer with a head (`ze-factory/adapters/tracker-github/src/gh-pace.ts`). The port gives this as `budget()`: the limit, the remaining calls, the reset time and `low`.
- GitHub keeps separate budgets, and `X-RateLimit-Resource` names the budget of an answer (`core`, `graphql`, `search` and others). Only an answer of `core` changes the REST budget and `low`. An answer with no resource header counts as `core` for a REST call and as `graphql` for a GraphQL call. A `graphql` answer only sets `graphqlRemaining`. Answers of other budgets change nothing.
- The budget is low when the remaining calls are under `ghBudget.reservePercent` of the limit, or when the spend per minute since the first answer of this window (at least one minute) would use up the calls above the reserve before the reset. When the reset time passes, the budget is not low.
- A call has a priority, `must` or `may`. The port gives a `may` view of its methods, and `mayOf(port)` in `ze-factory/contracts/ports/src/tracker.ts` picks it (a port with no view, such as a fake, gives itself). While the budget is low, a `may` call to REST fails at once with the class `rate-limited` and `refused: 'budget-low'`, and no gh runs. A `may` call to GraphQL and every `must` call still go.
- The `may` callers are low-value polls that already live with a failed read: the start beat edit (`domain/jobs/src/start-beat.ts`), the list of the open sweep log (`domain/jobs/src/sweep-follow.ts`), the reads and the label copy of the stage rebuild (`domain/claims/src/stage-rebuild.ts`), the team stop read (`domain/director/src/stop.ts`) and the three checks of the intake before its write (`domain/jobs/src/intake-take.ts`). The ownership gate, the claim release, the label swap, the push comments and the read-back of the intake stay `must`.
- The loop logs `gh-budget-low` once per window of the limit and `gh-budget-ok` once when the budget is no longer low (`domain/director/src/gh-note.ts`).

## Outage breaker: a sample of a beat

- During the cooldown, a run wants to beat with a REST edit. It sends no request. It beats with the GraphQL form, because that scope is closed. A pick run in another worktree sends no request either.

## Failure classes: the end of a count

- When the runner posts the `released` marker for the item, it clears the count of each operation of the item. It does this through the attempt ledger (`clearItem` in `ze-factory/domain/director/src/finish-release.ts`), not with a shell line. The line `host-state:clear-item-attempts` below is the form for a person.

## Failure classes: samples of a beat, a push and a count

- A beat of the claim comment fails with a 403 and the text "Resource not accessible by integration". The run edited the same comment 6 minutes before. The class is `credentials-lost`. The run exports the token and edits once more. Only when that edit fails too, the class is `permission-denied`.
- A push is refused because the remote branch moved. The class is `stale`. The outcome is `failed` and the runner releases with the reason `stopped`. The next run of the item reads the claim marker and the branch again and decides the step again. A push that a hook or a branch protection refuses is `permission-denied`: the outcome is `blocked` with a `QUESTION` for the owner.
- A run on issue 42 has an outage on a push, with a budget of 4. It attempts 3 times and pauses with the line `retry in handle-a-refused-write: outage vcs:push-branch attempt 3 of 4`. The next run of the slot resumes. It reads the count 3 and has one attempt left. That attempt fails too. The budget is used up, and the run releases with the reason `blocked`.

## Transition rows: an event posts once

- Before you post an event, read the item. When the same marker of this round, posted after the claim marker of your run, is there, do not post it again.

## Transition rows: the default postconditions

- The default postconditions of each row:
  - The event of the row is on the item once, after the claim marker of the run.
  - The issue holds exactly one stage label, the To state of the row. A row whose To is "closed" leaves no stage label, and the issue is closed.
  - The run that held the claim posted a `released` marker with its run id and the reason of the row, and its claim ref is gone. A released ref that the run could not delete goes later, as the section "Sort a claim ref" of `ze-factory/docs/runner/claims.md` says for a released ref. A row of the sweep or of the question desk holds no claim and releases nothing.

## Transition rows: a row done again

- A run that does a row again reads each postcondition first and skips each one that holds, as the section "Runs: finish once" above says. When all hold, it reports the row complete and writes nothing.

## The thread effects and the draft conversion

- The effects `reply-thread`, `resolve-thread`, `reopen-thread` and `convert-pr-to-draft` are in `ze-factory/domain/effects/src/effect-thread.ts` and `ze-factory/domain/effects/src/effect-write.ts`. The allowed states are in `allowedEffectsOf` of `ze-factory/domain/process-rules/src/transition-rows.ts`: `reply-thread` and `convert-pr-to-draft` in red and green, `resolve-thread` in red, green and code review, `reopen-thread` in code review.
- A thread effect has the fields `pr` and `thread` (the node id), and `bodyFile` for a reply. The check before the first write refuses an effect whose `pr` is not the PR of the run, and a thread that is not in the list of the threads of that PR. It also refuses a reply with an empty body, and a reply whose first line is a marker word (the rule of a `comment` with the marker `none`). The runner reads the thread list once for each result, with the retry budget of the other reads. When that read fails on every try, it refuses the effect with the reason.
- The write reads the threads again first. A thread that is already resolved (for `resolve-thread`) or already open (for `reopen-thread`) is `done` with no write. A `reply-thread` is always written when the effect has no intent line. Only the read-back after an intent line or a lost answer asks if the reply stands. The reply stands when the newest comment of the runner login on the thread has the same text (line ends `\r\n` count as `\n`, the ends are trimmed) and was posted after the claim comment of the run. A reply from before the claim never stands. When the claim comment cannot be read, no reply stands.
- `convert-pr-to-draft` reads the PR first. A PR that is already a draft is `done` with no write. A PR that is not open is refused. The tracker call is the GraphQL mutation `convertPullRequestToDraft`. In green the effect is also refused, before any write, when the same result holds a `GREEN READY` comment (`implementation-ready`) or a swap to `code-review`, because code review needs a PR that is ready for review. A `mark-pr-ready` later in the result lifts that refusal. The check of the effects after a `convert-pr-to-draft` or a `mark-pr-ready` sees the draft flag as it will be after them. Code: `ze-factory/domain/effects/src/effect-draft.ts`.
- The ledger lines of these effects have an empty receipt. A GitHub error follows the failure class of the call: the budget of the class, the retry line, then `blocked`, as for each other write.

## The push of a result

- The runner runs the gates, then the push, when the result asks for a `push` effect. The gates return the head that they checked. The push sends that sha from the main clone (`pushSha`), never the branch name from the worktree, so a commit that a session adds after the gates is never pushed. A push with no gated sha ends the run as `failed` with the cause `defect: push-not-gated`. An order with no recorded branch, or a PR whose head is in another repository (the names are compared in any letter case), ends it as `failed` with the cause `defect: push-branch-not-recorded`, before any push. The word `push-input-invalid` of the push (no default branch, a bad sha, a bad ref) is a defect of the runner too: the run ends `failed` with the cause `defect: push-input-invalid`, the push is sent once, and there is no retry and no wait. These causes have the trace class `runner-fault`. The push reads the branch from the field `targetBranch` of the run record, and it names that branch as the adopted one when it is not `issue-<n>`. The word `push-tracking-failed` means that the push landed and only the local tracking ref failed: the runner counts the push as done and does not send it again. A refused config key of the main clone (`git-config-refused: main-clone:`) or a refused remote url (`remote-refused-url:`) is a fault of the runner: the run ends `failed` with the cause `defect: <word>`, and the runner drains with the reason `runner-fault`. The runner reads the word that the push gives (`remote-moved`, `remote-refused`, `push-auth`, `push-timeout`) from the message of the error first, and it reads the text of stderr only when the message holds no word. A head that moved after the gates refuses the round and the gates run again. Code: `ze-factory/domain/effects/src/effect-push.ts` and `ze-factory/domain/effects/src/effect-push-plan.ts`.
- When the run has no commit to push and an earlier effect of the list waits, the runner writes the earlier effects and marks the push done.
- Another session can push to `issue-<n>` during the claim, for example a merge of main. Before the push, the runner fetches the branch. When it holds commits that the worktree does not have, the runner stops the push. The outcome is `failed` with the class `stale`, and the next run decides again. The work order is not given back with a gate failure.

## The push action: no hook retry

- The runner pushes with the hook switched off, after its gates, so the pre-push hook never runs in the push of the runner and there is no retry for it. After each push the runner reads the remote head. When it is not the gated sha, the effect is not done.
- A person who pushes by hand runs the hook of the repository. The hook can run for more than 10 minutes, and GitHub can then close the connection (exit code 141). Run that push as a background task and wait for its exit. Do not pipe it.

## The push without the hook

- `push-without-hook`: `git push --no-verify origin issue-<n>` Only for the one push of the tests of a system change.

## The place of the release in a swap

- The runner releases the claim at the place that the row of the swap gives. For the rows `plan-handoff`, `red-handoff` and `green-handoff` the release comes before the swap: a reviewer can claim a few seconds after it. For each other row it comes after the swap. The row `code-approve` keeps the claim through the swap and releases with the reason `waiting`.

## The release of a hand-off

- The runner releases the claim before the label swap: a reviewer can claim a few seconds after the swap, and a released marker after its claim reads as the end of its claim.
- The runner releases the claim before the label swap and removes the worktree: a reviewer can claim a few seconds after the swap, and a released marker after its claim reads as the end of its claim.
- The runner releases the claim before the label swap and keeps the work branch: a reviewer can claim a few seconds after the swap, and a released marker after its claim reads as the end of its claim.
- The runner releases the claim at the place that the row of the transition table gives.
- The runner keeps the claim through the swap and releases it after the swap. An approval is no hand-off: the rule "release before the swap" does not apply.

## Checks before the first write

- The runner checks all effects of a result before it writes the first one. One failing check refuses the result with the refusal text of that effect. Nothing is written then.
- The first read of the item and of the PR is the snapshot of the checks. When it cannot be read, the run ends before the first write as `failed` with no write (`failed-no-write`) and the cause `snapshot-unreadable`. The worktree stays.
- The checks before the first write read the tracker and the git remote, and they write nothing. They are the body files, the references of placeholders, the shape of each effect, the label rules, the marker lines, the swap rows, the verdict status, and the guard of the first guarded effect.
- The effects that are done are not checked again. An effect with an intent line in the ledger is checked only when it is written: its write may have landed.
- A check that needs the state after an earlier effect of the same result waits for that effect. For example a marker that names the new head, or a swap that needs the verdict marker that the same result posts. The runner checks it right before its write, as it did before.
- A check that reads the labels of the item sees the labels as the earlier effects of the same result leave them. The runner adds each earlier `add-label` and removes each earlier `remove-label` in its own copy of the labels, and writes nothing. A label effect that is done is already in the labels of the item.
- A status after a verdict comment of the same result is checked at once: the round and the kind of the verdict are known from the list.
- A swap with the row `red-handoff` needs the draft PR. When the item has no PR and no effect `open-pr` stands before the swap, the runner refuses the result before the first write, with the text that names the effect to add. Why. In a red run of #3607 the result had `push`, the ready marker and the swap, but no `open-pr`. The item went to `stage:red-review` with a branch and no PR, and each red-review order failed with `worktree-add-failed`, because a red-review worktree needs the head of a pull request.
- A placeholder `{{url:N}}` or `{{issue:name}}` that names an earlier effect of the list waits for the receipt of that effect. A placeholder that names no earlier effect refuses the result before the first write.

## What the runner sets itself

- The runner does each step that it can do with no input from the model. It sets the value, and it does not refuse the model for it. The code is `ze-factory/domain/effects/src/effect-normalize.ts` and `ze-factory/domain/effects/src/effect-resolve.ts`.
- The marker fields: the runner replaces `worker`, `planner`, `model`, `round`, `vendor` and `run` in the first line of a marker with its own value, right before the check. It adds a field that is missing, in its place. It writes the replaced body. The markers are `PLAN READY`, `RED READY`, `GREEN READY`, `DISPUTE`, `DISPUTE ACCEPTED`, `DISPUTE REJECTED` and `PICK`. The round of a dispute answer is the round of the newest `DISPUTE` marker.
- The `sha` of `RED READY` and `GREEN READY`: when a `push` effect of the same result comes before the marker, the runner sets the head that this push gives, whatever the model wrote. When no `push` comes before the marker, the runner fills the sha only when it is missing, empty or `none`, and then it uses the remote head. Another non-empty value stays, and the check refuses it. The check before the first write does not refuse a sha that the push will give. The write sets the head right after the push.
- A forgotten push: when the run has commits that are not on the remote, and no `push` effect comes before the ready marker, the runner refuses the marker with the text `the run has commits that are not pushed: put a push effect before this marker`. It checks this before the first write, so nothing is written. A run with no commit of its own and `sha=none` gets the remote head.
- The description of a `verdict-status`: the runner sets the round and the model from the verdict, as for the verdict comment. The word stays as the model wrote it.
- The verdict: the runner sets line 2 (`ROUND: n`) and the fields `stage`, `round`, `reviewer`, `model`, `author-model` and `independence` of line 3. It adds a missing `ROUND` line.
- The runner never sets a claim of the model. The `sha` of a verdict says what the reviewer reviewed. The `sha` of `DISPUTE ACCEPTED`, `VERIFIED`, `QUEUED` and `READY FOR OWNER MERGE`, and the fields of `FROZEN LINE MISSING` and `RED CARRIED`, stay as the model wrote them. The check refuses a wrong one.
- The `sha` of `VERIFIED` is the sha of main or the sha of a scratch worktree of this run, and a refusal names the accepted shas. The runner takes a scratch sha only from a line of `scratch-worktrees.jsonl` whose path is under the scratch root and that git still shows at the sha that the runner recorded when it made the scratch, so a line that a model adds never adds a base (`ze-factory/domain/director/src/finish-scratch-bases.ts`).
- The runner logs the event `effect-normalized` with the index of the effect and each replaced field, as `round: 4 -> 1`. A rewritten target is logged as the event `effect-retargeted`.
- The target of a comment: a marker has one right target. A verdict in red review or in code review goes on the PR. Each other comment goes on the issue. The runner uses that target, whatever `on` says.
- The row of a swap: when the named row does not pass but exactly one other row passes for the same `from` and `to`, and that row has the same release place and the same release reason as the named row, the runner uses that row. It logs the event `effect-resolved`. The runner decides this once, before the first write, with the facts of that time. A row that would move the release before or after the swap is never used, because the order of the effects after the swap would change. When no row or more than one row fits, or when `to` differs, the runner refuses the swap as before.
- `expectedRedFailures` is `false` or unset in each state. The value `true` outside a red run is a problem of the result file.

## The stage label of a PR

- The stage label of an issue is the authority of the stage label of its PR. The PR holds a copy.
- After `swap-state-label` and after `open-pr`, the runner copies the stage label. The code is `ze-factory/domain/effects/src/effect-follow.ts` and `ze-factory/domain/process-rules/src/stage-copy.ts`.
- After a swap, the target is the PR of the run: its pull number, or else the open PR of the branch `issue-<n>`. After `open-pr`, the target is the new PR.
- The runner reads the issue and the PR. It copies only when the PR is open and line 1 of its body is `Closes #<n>`.
- It adds the stage label of the issue to the PR. It removes each other stage label from the PR. It keeps each label that is no stage label.
- An issue with no stage label gives a PR with no stage label: the copy removes each stage label of the PR and adds none. An issue with two stage labels gives no copy.
- The copy is no effect. A model never lists it. The ledger has no line for it. The runner does it after the `done` line of the effect.
- A failed copy does not fail the run. The swap stays done, and the ledger keeps its outcome. The runner logs the event `stage-copy-failed`.
- The copy is idempotent. A PR that holds the right label gets no write. A resumed swap whose write landed copies again.
- The runner logs `stage-copied` with the label and the labels that it added and removed. It logs `stage-copy-skipped` with the reason when the PR is closed or does not close the issue.
- In a claim pass that reads the board, the runner rebuilds the stage label of open PRs. The code is `ze-factory/domain/claims/src/stage-rebuild.ts`. A PR whose board labels differ from its issue is read again and repaired. The rebuild reads the PR first and the issue last, so the issue label is the newest fact before the write.
- The rebuild repairs at most 5 PRs in one pass.
- The rebuild runs in a pass that has a free slot and no hold. A pass that made a new claim repairs at most 1 PR, with a limit of 5 seconds (`STAGE_BUSY_CAP` and `STAGE_BUSY_LIMIT_MS`). A runner with enough work claims in nearly every pass. A rule that skipped each pass with a claim let a PR keep a wrong or missing stage label for days: a live run showed 21 of 43 open PRs with no stage label. A pass with no claim repairs up to 5. A pass with no free slot reads no board, so it repairs nothing.
- The rebuild covers the PRs whose issue is open and on the board page.
- A PR of any author whose first line is `Closes #<n>` gets the label, and it loses its stage labels when the issue has none.
- The rebuild stops at its first failed write. A PR whose repair failed waits and is tried again: the wait is 10 minutes after the first failure, doubles with each failure and stops at 6 hours. A change of its `updated_at` makes a new key, so the PR is tried at once. The whole pass has a limit of 30 seconds. On the limit, or on a thrown error, the runner logs `stage-rebuild-timeout` or `stage-rebuild-failed` and returns. The result of the claim pass never changes.
- The limit can cut a write of the labels of one PR in the middle, so the PR holds both its old and its new stage label. The next pass repairs it. A cut marks no key as seen and counts no failure. The next pass reads the labels of the PR again, and it removes the old label that is left. `ze-factory/domain/claims/test/stage-rebuild-busy.spec.ts` proves this in the test ADSR-20.
- The first ticks after a start set the label on each open PR that has none.
- A route never reads the stage label of a PR. It reads the issue.

## A result applied again

- A result is applied again after a refusal or after a restart. The ledger `effects.jsonl` of the run folder lists the effects that are done.
- An effect that is done is not written twice. The runner skips it and keeps its receipt.
- The runner refuses a result that changes an effect that is done. The refusal names the index of the effect. A change is another kind, another effect text, another body file, or no effect at that index. The runner writes a hash of the effect and its body file into the `intent` line of the ledger, in the same write as the intent. The hash is of what the model wrote, not of the body that the runner replaced fields in. The `intent` line of an effect with a replaced body also holds `bodySig`, the hash of the body that the runner writes. After a crash, the read-back finds the comment by the body that the model wrote, by the replaced body, or by `bodySig`, so a changed round never writes the comment twice. A line that is done has its hash that way. An effect with an `intent` line and no done line gets the same test after a crash: when the hash of the intent differs from the hash of the effect in the result, the runner refuses it with the same text and writes nothing, so GitHub never gets a second comment. An intent line with no hash (an old ledger) goes the old way: the read-back, then the write.
- A ledger from before the hashes has no hash for an applied effect. The runner cannot prove such an effect unchanged. It accepts the result when the kind of the effect at that index is the same, does not write the effect again, and logs the event `applied-effect-unverified` with the index.
- The guard of the first guarded effect judges the item as it stood before the own writes of the run. It leaves out each comment that the ledger records with a comment id, and each marker with the url of such a comment. So the own verdict comment of the run never makes the item not eligible.
- A comment or a marker of another run, of another agent or of a person is never left out. A marker of another author after the claim still ends the run as `failed` with the cause `item-changed`. An item that is not eligible before any own write still ends as `failed` with the cause `not-eligible`.

## The checks of the runner on a result

- The runner does an effect only when its kind is in the allowed effects of the work order. It checks each swap against the transition table, and refuses a swap that no row allows.
- It refuses a body file outside the run folder, a first line that is not the text of its marker key, and each `claim`, `released` or `trace` marker. Only the runner writes those.
- It checks the result file itself: the `runId` is the run id of the order, `failed` and `blocked` have a `cause`, `requests` go only with `needs-input`, and `expectedRedFailures` is true only in a red run. `paused` and `needs-input` have no release reason. Each other outcome has one of its own, as the table above shows.
- The reason of the result is the reason of the row of the swap, when the row names one. When the row releases before the swap, the swap is the last effect of the list. A marker that carries a commit (`tests-ready`, `implementation-ready`, `dispute-accepted`) comes after the `push` effect.
- Before a verdict or a ready marker goes out, the runner reads the item again. A new head, a new author marker or a new contributor ends the run as `failed`, with no verdict.
- A refused effect, a failed gate or a wrong result file comes back to you as a follow-up, at most `limits:gate-rounds` times in one run.
- A push by the session itself ends the run as `failed` with the cause `session-pushed`. The slot is parked with the cause `session-pushed`, and its label says `parked: session-pushed`. It rests for its wait, then claims once. The item gets the label "needs you". The commits stay on the branch. A person removes them or keeps them. The next run sees them as foreign commits, as the section "The push of a result" says.
- The runner knows its own push. The `intent` line of a push in the ledger holds the sha that the runner is about to push (`receipt.head`). When the runner dies after the push and before it stores the head, the next finish finds the sha in the ledger, logs `own-push-found` and goes on to the effects. It pushes nothing more. A commit of the run on the remote that no ledger line names is a push by the session.
- The runner reads a plan as one with no RED files when the `red-files` block of the plan-ready comment names no path and either the plan or that comment states "RED files: none", or the plan names no test file. A `red-files` block that names a path always means RED files.

## Tracker writes of the runner for an effect

The runner writes each effect with these calls. A worker session never runs them: it adds the effect to its result file.

- `rerun-failed-jobs`: `gh run rerun <run id> -R $R --failed`
- `rerun-verdict`: `gh run rerun "$(gh run list -R $R --workflow ci.yml --commit <head sha> --limit 1 --json databaseId --jq '.[0].databaseId')" -R $R --failed` It re-runs the failed jobs of the newest CI run on the head, so `Verdict` reads the new `review/verdict` status and `CI` turns green.
- `mark-pr-ready`: `gh pr ready <pr> -R $R` It turns a draft PR into a PR that is ready for review.
- `set-verdict-status`: `gh api repos/$R/statuses/<head sha> -f state=<success|pending|failure> -f context=review/verdict -f description="<APPROVED|NOT READY|CHANGES REQUESTED> round <r> by <model id>"` A new status on the same commit and context replaces the earlier one.
- `post-review`: `gh api repos/$R/pulls/<pr>/reviews --input <file>` The file is JSON: `{"commit_id":"<head sha>","event":"COMMENT","body":"<summary>","comments":[{"path":"<file>","line":<n>,"side":"RIGHT","body":"<finding>"}]}`. It submits one comment review with a comment on each line.
- `enqueue-pr`: `gh pr merge <pr> -R $R --disable-auto && gh api graphql -f query='mutation{enqueuePullRequest(input:{pullRequestId:"<PR node id>",expectedHeadOid:"<head sha>"}){mergeQueueEntry{state}}}'` The PR node id is `gh pr view <pr> -R $R --json id -q .id`. It prints the state of the new queue entry.
- `dismiss-review`: `gh api -X PUT repos/$R/pulls/<pr>/reviews/<review id>/dismissals -f event=DISMISS -f message="<the message of the effect>"` The runner sends the `message` field of the effect as it is. It refuses the effect unless an approving verdict comes earlier in the same effect list, and unless the review is a `CHANGES_REQUESTED` review of the login of the run on a commit that is not the head. A review that is already dismissed has another state, so it is refused too.
- `queue-pr`: `gh pr merge <pr> -R $R --auto --match-head-commit <head sha>` The queue refuses `--squash`.
- `edit-issue-body`: `gh issue edit <n> -R $R --body-file <file>`

## Tracker reads: the forms for a person

The runner reads the same facts through its ports and gives them to the worker as input files (`pr-reviews.json`, `body-history.json`, `queue-state.json`). These are the forms for a person.

- `list-old-change-requests`: `gh api --paginate repos/$R/pulls/<pr>/reviews --jq '.[] | select(.state == "CHANGES_REQUESTED" and .commit_id != "<head sha>") | .id'`
- `read-body-history`: `gh api graphql -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){userContentEdits(last:100){nodes{editedAt diff}}}}}' -f o=<owner> -f r=<repo> -F n=<n> --jq '.data.repository.issue.userContentEdits.nodes | sort_by(.editedAt) | .[] | "\(.editedAt)\n\(.diff)\n---"'` It prints each saved text of the body of issue <n>, the oldest first. The first entry is the body at creation; each later entry is the full body after one edit. An issue body with no edit prints nothing: its body is still the first text.
- `queue-state`: `gh api graphql -f query='query{repository(owner:"<owner>",name:"<repo>"){pullRequest(number:<pr>){state headRefOid mergeQueueEntry{state} timelineItems(last:50,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{__typename ... on AddedToMergeQueueEvent{createdAt} ... on RemovedFromMergeQueueEvent{createdAt reason beforeCommit{oid}}}}}}}'`

## Version control and host state actions of the runner for a push

- `push-branch`: `git push origin issue-<n>` The runner pushes with the hook switched off, after its gates, and then reads the remote head.
- `clear-item-attempts` (a form for a person; the runner clears through the ledger): `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && rm -f "$D/attempts/<n>."*` It clears the count of each operation of issue <n>.

## The outcome of a run after a failure class

`ai-sdlc/common-knowledge/failures/failure-classes.md` gives each class its retry budget and the recovery of a call. These lines are the part that sets the outcome of a run. A single-job pass holds no claim, so it skips the ownership and release parts.

- `ownership-lost`: the outcome is `ownership-lost` at once, and for good. The runner pushes nothing and writes nothing more to the item. The run never takes the item back, also when a later read shows no other owner. The remote that refuses a claim create because the ref exists gives the same class.
- `rate-limited`, used up: the runner keeps the claim and its worktree, writes the `retry` line in the trace note, and ends the run. The lease or the next run of the slot continues the item. A rate limit never makes the outcome `blocked`, never asks a person and never stops the slot.
- `push-content-refused` is no class of a failure. A push that the remote refuses with `GH013` or `GH001` is tried once. The effect checks the ownership, posts `NEEDS-HUMAN push-content-refused: ...` with the line of the remote, adds the label `wait:owner` and ends `blocked` with the cause `push-content-refused: <line>`. The commits stay in the worktree. The cause is no `permission-denied`, so the runner does not stop: a repository rule on one item is no fault of the token (PSH-09 to PSH-11).
- `permission-denied`: no retry. The outcome is `blocked`. The runner releases as it does for a call that only a person makes: it posts the owner question with the denied action and its response, and adds the label `tracker.labels:waiting-on-a-person`. When the denied call is the release itself, the run ends with no write, as `outage` used up says.
- `invalid-transition`: no retry. The runner verifies the ownership with a read. Ownership lost: as `ownership-lost`. Otherwise the outcome is `failed`: it releases with the reason `stopped` and writes a `stop` line that names the write and its response. A `file-issue` that the tracker refuses for good, such as a label that does not exist (`gh` says `could not add label: '<name>' not found` and creates nothing), is no run end: the runner drops its intent from the ledger and asks the model for a follow-up of the kind `refused` that carries the first line of the tracker error, so that the model sends the effect again with an existing label.
- `stale`, used up: the outcome is `failed`, and the runner releases with the reason `stopped`.
- `outage`: before a write, the runner verifies the ownership first. Used up: when the tracker takes writes and the ownership is verified, the outcome is `blocked`: it releases with the reason `blocked`, and names the scope and the class in the marker. Otherwise the outcome is `failed` with no write: it posts nothing on the item, keeps the worktree, and lets the lease end.
- `ambiguous-write`: before a new attempt of a write that is not there, the runner verifies the ownership. For each class that ends a run after its retries, the event `run-ended` carries the first line of the tracker error (at most 300 characters) as `reason`, so a person can read the cause in `events.jsonl`.
- A write that waited for the outage breaker is never sent again by itself. Before it, the runner verifies the ownership of the item, as the section "Ownership before each write" says. A run that waited for the breaker and finds that its ownership is lost does not write. Its outcome is `ownership-lost`. Sample: a run that holds an unsent `GREEN READY` post reads its claim marker first, then checks the comments for its marker, and only then posts it.

## The read-back of a queue request

- After a lost response of `queue-pr` or `enqueue-pr`, the read-back (`ze-factory/domain/effects/src/effect-back.ts`) reads the queue state of the PR (`tracker.queueState`). An `entry` that is set means the write is there: the effect is done, and the runner does not request again. An `entry` of `null` means the write is not there, and the runner writes again within the budget.
- The check before the first write (`checkQueue` in `ze-factory/domain/effects/src/effect-check.ts`) refuses `queue-pr` when the head of the PR is not the `sha` of the newest approving code verdict. The write passes the head that it reads right before the call (`--match-head-commit` for `queue-pr`, `expectedHeadOid` for `enqueue-pr`), so GitHub refuses a request when the head moves in between.
- The runner posts no `queued` marker by itself. The marker is a `comment` effect of the result. A refused request comes back to the worker as a follow-up, and a new head starts the merge route again at its first line in the next order.

## Safe reads of the files of a run

- The runner reads `result.json`, each body file and each file of the run folder that it trusts with `readSafe`. A link, a FIFO or any file that is not a regular file is refused, and the read never waits on it. A refused read of `result.json` is an invalid result with a follow-up that names the file and the reason. A refused body is a refused round and nothing is posted.
- The caps: a body is at most 65536 bytes, `result.json` at most 1 MiB, and a file that the runner wrote itself (`order`, `accepted`, `ending`) at most 4 MiB. A file over its cap is refused.
- The runner reads a body file again right before the write and checks it again. So a body that is swapped for a link after the intake is refused too.
- A refused file of the runner (`work-order.json`, `result-accepted.json`, `ending.json`, `made.json`, `scratch-worktrees.jsonl`) counts as absent. A list of scratch worktrees that is refused lists nothing, so no scratch is saved or removed.
- The ledger `effects.jsonl` is read with `readSafe` too, with the cap of the files of the runner. A ledger that is refused is not read as an empty ledger, because an empty ledger would write each effect again. The read and the append fail with a state error that names the refusal, and the run ends `failed` with no effect written. Code: `ze-factory/domain/effects/src/ledger-safe.ts`.
- Code: `ze-factory/domain/work-order/src/result-files.ts` and `ze-factory/domain/effects/src/effect-body.ts`.

## The read-back of `file-issue`

- After a lost answer, the read-back lists the issues of the login of the run that were created since the claim (`tracker.issuesCreatedBy(login, since)`, any state). It finds the issue by its exact title and by its body: the body must be the written body or one of the signed bodies of the effect. So an issue with the same title that another slot filed in the same window is not taken as the issue of this run. When it finds one, the effect is done, and no second issue is filed. The check against a duplicate title uses the same list for the open titles.

## The limit of paused rounds

- A run that the person paused is continued up to `limits:paused-rounds` times. The runner reads the count from the limits file. Without the line it uses the built-in count.

## The owner merge row and the end of a PR

- The row `merge-owner` of the transition table moves `merge` to `merge` with the event `ready-for-owner-merge`. It sets the label `wait:owner`, and the run releases with the reason `waiting`. The table is `ai-sdlc/common-knowledge/states/transition-table-green-to-merge.md`.
- A PR that is closed unmerged in a state from red to merge gives the route `pullClosed`: the order has no model, the item is `blocked` and waits for the owner. The way out is that the person reopens the PR, or moves the item to plan, and then removes the label.
- The ended PR is a fact of its own (`snapshot.endedPull`, read with `tracker.endedPullOf('issue-<n>')` when the pick knows no open PR). It is never `snapshot.pull`: an old closed or merged PR is never the PR of the order, the review head, or a source of markers. The fact counts only for a PR of this repository (never a fork) with a trusted author: `endedPullOf` reads the author and the author association of each PR and keeps only the PRs of a trusted author, as it does for a supplied PR (ADTG-36B). It counts only when the close or the merge is newer than the newest stage marker of the item and newer than the newest `released` marker with the reason `blocked`. An item with no stage marker yet takes the newest `claim` marker as the start (PEN-11). So a close from an earlier cycle gives no park, and the same close never parks the item again after the person removed `wait:owner`. The snapshot holds no label event times, so the markers are the stage clock.
- A PR that is merged while its issue stays open for longer than `limits:merged-open-grace` gives the route `mergedOpen` in the state `merge`: the order has no model, the item is `blocked` and waits for the owner. The runner closes no issue by itself. Under the grace time the item waits as before.
- Code: `pullEndOf` in `ze-factory/domain/process-rules/src/route-facts.ts` and `ze-factory/domain/work-order/src/route.ts`.

## The finish: steps and scenarios

Kinds: V is a valid case, I an invalid one, X an exceptional one. The code is in `ze-factory/domain/director/src` (the finish) and `ze-factory/domain/effects/src` (the effects).

| Step                   | Input                                        | Action                                                                     | Output                                     | Who              |
| ---------------------- | -------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------ | ---------------- |
| E1 intake              | `result.json`, the bodies, `work-order.json` | read through `readSafe`, check the schema, the files and the outcome rules | `result-accepted.json`, or a follow-up     | runner           |
| E2 ownership           | the comments of the item                     | `ownershipGate`                                                            | go, `ownership-lost` or no write           | runner           |
| E3 session push        | the base sha, the remote head, the ledger    | `sessionPush`                                                              | go or `failed` `session-pushed`            | runner           |
| E4 clean check         | the worktree                                 | `cleanBefore` with the self-check                                          | go or a follow-up                          | runner           |
| E5 gates and push plan | the gated head                               | gates, then `push: gated`                                                  | the sha to push                            | gates and runner |
| E6 effects             | the list of effects                          | check all, then write each with its ledger line                            | receipts in `effects.jsonl`                | runner           |
| E7 closing             | the outcome                                  | swap and release in the order of the row                                   | the label and the `released` marker        | runner           |
| E8 release             | the worktree and the claim                   | `releaseStep`                                                              | released, or failed with no write          | runner           |
| E9 session end         | the harness                                  | exit keys, worktree removal                                                | hand-over to the worktree rules            | sessions         |
| E10 trace              | the ending, the usage                        | `postTrace`                                                                | the `trace` marker, or `trace-unposted.md` | runner           |
| E11 after the end      | the ending                                   | event `run-ended`, free the slot                                           | one event for the run                      | runner           |
| E12 report             | the events and the run folders               | `runEndsOf`                                                                | one row for each run                       | `zf-run-report`  |

Scenarios of the finish:

| Step | Scenario                                                         | Kind | End state                                                                                                                                                   |
| ---- | ---------------------------------------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1   | valid result                                                     | V    | `result-accepted.json`, the stages run                                                                                                                      |
| E1   | result missing                                                   | X    | failed `result-missing`, worktree kept                                                                                                                      |
| E1   | result invalid by schema, files or prefix                        | I    | follow-up, at most 5 intake rounds, then failed                                                                                                             |
| E1   | invalid result after effects were done                           | I    | follow-up that keeps the done prefix                                                                                                                        |
| E1   | `result.json` or a body is a link or a FIFO                      | I    | follow-up "is a link" or "not a regular file"                                                                                                               |
| E1   | body over 65536 bytes, result over 1 MiB                         | I    | follow-up                                                                                                                                                   |
| E1   | body swapped for a link after intake                             | I    | refused round, nothing posted                                                                                                                               |
| E1   | outcome contradicts the effects                                  | I    | follow-up                                                                                                                                                   |
| E1   | event marker that moves the stage with no swap                   | I    | follow-up                                                                                                                                                   |
| E1   | a hand-off outcome with no hand-off effect                       | I    | follow-up                                                                                                                                                   |
| E1   | plan-gap hand-off with a push                                    | I    | follow-up, no gate run                                                                                                                                      |
| E1   | blocked with no record                                           | I    | follow-up, at most 5 intake rounds                                                                                                                          |
| E1   | blocked or paused or failed with a waiting `push`                | I    | follow-up "has no push: remove it", no gate run                                                                                                             |
| E1   | blocked with the cause `environment: <why>`, no record           | V    | blocked, class `environment`, cooldown, no count                                                                                                            |
| E1   | intake rounds used up                                            | X    | failed `result-invalid`, the gate rounds are not touched                                                                                                    |
| E1   | `trace.read` with an absolute path under the clone               | V    | cut to a relative path, no round                                                                                                                            |
| E1   | decide second result with no effect                              | V    | the done prefix is implied, the pick is posted once                                                                                                         |
| E1   | comment with no `on`                                             | V    | `on: issue`                                                                                                                                                 |
| E1   | crash during a made result                                       | X    | effects resume from `made.json` and the ledger                                                                                                              |
| E1   | stored outcome after a crash                                     | X    | the same class, from `ending.json`                                                                                                                          |
| E2   | the newest marker is the own claim                               | V    | go                                                                                                                                                          |
| E2   | a proof inside the margin, an effect that does not move the item | V    | go with no read                                                                                                                                             |
| E2   | a proof that is old, or a lease with less than 8 minutes         | X    | a fresh read decides                                                                                                                                        |
| E2   | another run holds the item                                       | X    | `ownership-lost`                                                                                                                                            |
| E2   | the comments cannot be read                                      | X    | failed with no write, trace tried once                                                                                                                      |
| E2   | owner lost during an ambiguous retry                             | X    | `ownership-lost`, no resend                                                                                                                                 |
| E3   | session pushed itself                                            | I    | failed `session-pushed`, slot needs a person                                                                                                                |
| E3   | crash after the own push, before the head is stored (OWP-01)     | X    | the ledger names the sha: go, no second push, handed off                                                                                                    |
| E3   | crash before the own push reached the remote (OWP-02)            | X    | one push, handed off                                                                                                                                        |
| E4   | dirty files                                                      | I    | follow-up                                                                                                                                                   |
| E4   | plan-gap hand-off with files not committed                       | V    | released, worktree kept, no push                                                                                                                            |
| E4   | dispute hand-off with commits not pushed                         | V    | released, worktree kept, `dispute-<sha>.patch` in the run folder                                                                                            |
| E4   | self-check crashes with no report                                | X    | failed `self-check-failed`, no round                                                                                                                        |
| E5   | HEAD moved after the gates                                       | I    | refused round, gates again                                                                                                                                  |
| E5   | push with no gated sha                                           | X    | failed `defect: push-not-gated`                                                                                                                             |
| E5   | PR cap reached before the gates                                  | V    | stopped `pr-cap`, class `cap-stop`, no gate run                                                                                                             |
| E6   | first snapshot unreadable                                        | X    | failed with no write, `snapshot-unreadable`                                                                                                                 |
| E6   | two identical comments                                           | I    | the second is posted, the receipt url is not a match                                                                                                        |
| E6   | lost answer of a review                                          | X    | found by read-back, no second review                                                                                                                        |
| E6   | lost answer of `file-issue`                                      | X    | found by `issuesCreatedBy` and the exact title, no second issue                                                                                             |
| E6   | `rerun-failed-jobs` of a foreign run                             | I    | refused round                                                                                                                                               |
| E6   | push refused by a hook or protection                             | I    | blocked `permission-denied` with a `QUESTION`                                                                                                               |
| E6b  | push refused by push protection (GH013) or a size limit (GH001)  | I    | blocked `push-content-refused: <line>` with a `NEEDS-HUMAN` line and the label `wait:owner`, no `permission-denied`, no stop of the runner (PSH-09, PSH-10) |
| E6   | push is not a fast-forward                                       | X    | failed `stale`                                                                                                                                              |
| E6   | an effect fails after a done swap                                | X    | failed, with `moved: true` in the trace                                                                                                                     |
| E6   | `remove-label` of `wait:owner` after a settled comment           | V    | the label is removed                                                                                                                                        |
| E6   | `remove-label` of any other label                                | I    | refused round                                                                                                                                               |
| E6   | `remove-dependency`                                              | I    | refused round with the job text                                                                                                                             |
| E6   | owner merge                                                      | V    | row `merge-owner`: `wait:owner`, release `waiting`                                                                                                          |
| E7   | each worker row                                                  | V    | accepted by `checkSwap` and `checkClose`                                                                                                                    |
| E8   | not clean at the release, new commit after a push                | X    | failed `release-not-clean-after-push`, no round                                                                                                             |
| E8   | not clean at the release, only files                             | I    | follow-up                                                                                                                                                   |
| E8   | release unknown                                                  | X    | failed with no write, trace tried once                                                                                                                      |
| E11  | crash after the event, before the slot is free                   | X    | one row in the report                                                                                                                                       |
| E12  | `run-ended` with no run id                                       | I    | counted in `unreadable`                                                                                                                                     |

The effect `remove-label` is allowed only for `wait:owner`. The issue must hold the label, and a settled comment of the same result must come before the effect. A stage label is never removed this way.
