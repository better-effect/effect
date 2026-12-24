# Runner: claims, candidates and the pick

Package: `ze-factory/domain/claims`. It does the claim, the lease, the beat, the takeover, the pick list and the checks before a claim. The release is part of the finish of a run: `ze-factory/domain/director`.

## Claiming work

- All agents can share one account of the tracker. So an assignee and a comment are not locks. When you give way to another claim, do not remove the assignee: on a shared account it is also the assignee of the other claim.
- The agent id of a slot is `<login>/<machine>/<slot>`, as the runner makes it. Use it in each marker as it is written there.
- The lock is the claim. `tracker:create-claim` refuses a claim that exists. Then another agent has the item: pick another one.
- A refused claim with no live claim marker behind it: another agent is between its ref and its marker, or the ref is an orphan. You cannot tell which. Take the next line of the pick list. Do not delete that ref.
- Read your claim ref back after you post your claim marker. When the ref is gone and your marker is still the newest claim or released marker, create the ref again. When that create is refused, another agent claimed after you: read the markers again and follow the newest one.
- The name of a claim is `claim/<state>-<n>`. Every state uses this name, also the first run of the tests.
- An issue holds claims of one state only: the state of its stage label. Two workers can create the claims of two states of one issue at the same moment, because the ref names differ. So after your create succeeds and before you post your marker, read the stage label with `tracker:read-issue`. When it is not the state of your claim, delete your ref (your create made it), post no marker, and take the next line. Only the claim of the labelled state stays. Read the claim markers too: a live claim of another run in any state also gives your claim back (one lease for each issue: the section "One lease for each issue" below).
- After a successful claim: post the `tracker.markers:claim` marker with `tracker:post-comment`, and assign the issue with `tracker:assign-issue`.
- Post the claim marker only after the create of the claim succeeded. When you posted a claim marker and the create was refused, delete your marker with `tracker:delete-comment`. Do not edit it and post no `tracker.markers:released` marker: a released marker ends the claim of the agent that holds the ref. Then take the next line of the pick list.
- The lease: `limits:lease`
- A beat edits the one "claim" comment with `tracker:edit-comment`. It sets the new end of the lease, the step that you are in and your last pushed commit. The step is the name of the responsibility file that you work in, without `.md`, as the `tracker.markers:claim` marker says. A new claim names the entry file of the work order as its step, and the first beat after a result sets the step of the result. A beat posts no new comment. A new claim always posts its own new comment: never edit the claim comment of another agent or of a claim that ended.
- The run record keeps each step that the claim and its beats wrote, with the time of each. The trace turns them into the line `steps:`. The line holds only the steps that the run record keeps.
- Beat after each step of your work, and as `limits:beat` says.
- The beat has its own timer, so a long process of the run does not stop it. Examples: the prepare of a worktree, the preflight, the push.
- A claim is live as the claim holder file defines it (`ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`).
- A live claim marker still reserves the issue if its claim ref is missing. Do not claim it until its lease expires or a newer released marker ends it.
- When several claim markers are live, the newest claim or released marker decides who holds the issue; an older lease does not override a newer marker.
- The newest marker is the one posted last (`created_at`). A beat edits an older claim comment and changes only its `updated_at`: it does not make that marker newer. When the earlier holder beats after your takeover claim, your claim still holds. That run ends at its next read of the newest marker.
- A `tracker.markers:released` marker that is newer than the `tracker.markers:claim` marker and names its run id ends that claim, also when its lease is in the future. A stray released marker ends nothing. A claim ref that stays behind a released claim is a released ref: it goes as the section "Sort a claim ref" says, after a wait and a second read. Which refs go: the section "The refs that go" below, and the sort of a ref in `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`. How to read the holder: the section "The holder of an issue" below.
- A claim with a lease in the past is free for any agent. There is no waiting time.
- A claim belongs to one run, named by the `run=` field of its marker. A live claim with another run id is the claim of another worker, also when it has your agent id. How a run of your slot continues a claim of an earlier run of the slot: the section "The lease of another run of a slot" below. When the worktree of that earlier run holds commits that it did not push, they are part of the step: check them (no conflict markers, no uncommitted change), then go on from them and push them. Do not make them again.
- To take over such a claim: read the newest `tracker.markers:claim` marker again. When its lease is still in the past, post the `tracker.markers:released` marker with the reason `lease-expired`, delete the claim with `tracker:delete-claim`, and create your own claim. When the claim ref is already gone, still post the released marker, then create your claim. Two agents can take over the same claim within seconds. When your create is refused, or a claim marker of another agent is newer than your released marker, the other agent took over first: take the next line of the pick list, and delete no ref.
- After a takeover, start from the route of the state, by the newest marker that is not a claim, released or trace marker. The step in the old claim marker is the step of the other worker: do not start there. Make your own worktree with the suffix `-2` when the old one exists: a process of the old run can still work in it, and its uncommitted edits are not yours.
- Before each beat and before each push, read the newest "claim" or `tracker.markers:released` marker of the item. When it is not the claim with your run id, your claim ended: stop and push nothing. The outcome is `ownership-lost` (the section "Runs: the outcomes" below).
- When that read or the read of your claim ref fails, your ownership is unknown: push nothing and write nothing on the item (`ai-sdlc/common-knowledge/failures/failed-reads.md`).
- When that newest marker is a claim of another agent for another state, delete your own claim ref. For the same state, the ref has the same name (`claim/<state>-<n>`) and can be the ref of the other agent: do not delete it. That agent reads its ref back and creates it again. In both cases post no `tracker.markers:released` marker. A released marker newer than that claim would end it.
- If your claim ends while you have local unpushed commits, keep the branch, push nothing, and remove only your worktree.
- To release: delete the claim, and post the `tracker.markers:released` marker with the reason `done`, `handoff`, `waiting`, `blocked` or `stopped`. `done` is for an item that needs no more work by any worker, for example an issue that your step closed. `handoff` follows a ready marker, a verdict or a `DISPUTE` marker: another worker has the next step. `waiting` is for an answer of a person or a merge, with no such marker. `blocked` is for a cause outside the item that stops its next step, such as an open issue or a tool that does not run. `stopped` is for a claim that you end with the next step still free for another worker, such as a line that you may not work (`what-you-may-work.md`), found only after the claim.

## Who may write a marker

- The runner reads a marker only from a trusted author. An untrusted comment makes no claim, no released marker, no lease, no verdict, no ready marker and no escalation marker in this package. The question and answer queue is read by the work order (`newestQuestion`), not here.
- The adapter sets `trusted` on each comment, review and pull. A comment is trusted when its `author_association` is `OWNER`, `MEMBER` or `COLLABORATOR`, or when its login is in `trustedLogins` of `ze-factory.json`. The wiring adds the login of the runner to that list with `withOwnLogin` (`ze-factory/support/pick/src/author-trust.ts`), so the markers that the runner posts always read as trusted. The key `trustedLogins` is a list of non-empty strings. It is `[]` when absent.
- `isTrustedAuthor` in `ze-factory/support/pick/src/author-trust.ts` is the one function of this rule. The pick tool and the claims use it.
- A claim is live until `min(lease-until, updated_at + 2 x lease)`. A beat edits the comment and so moves `updated_at`. A claim that nobody beats ends at most 2 leases after its last edit, also when its `lease-until` is far in the future.
- After the post of its claim marker the runner reads the marker back. When its own marker reads as untrusted, the runner ends that claim: it deletes its own claim comment, gives its ref back and writes the event `own-marker-untrusted`. It leaves the assignee as it is. No slot then claims any line until the runner starts again, and the console says once that the login must be in `trustedLogins`. So a wrong config posts one comment for the start, not one for each tick.
- Clocks: a runner needs a clock within `limits:lease` minus `limits:beat` (26 minutes) of the clocks of the others. A larger skew can make a live claim look expired. NTP keeps machines within seconds, so no check exists.

## Claim holder and claim refs

These rules use only the claim ref `claim/<state>-<n>` and the `claim` and `released` markers. No other store holds a claim.

### The key and the id of a claim

- The key of a claim is the repository and the issue number. The repository is `R` of the tracker setup.
- A ref, a marker, a label or a comment in another repository never claims an issue of `R`, also when the number is the same. The upstream repository has an issue 42 too. A claim on that issue does not reserve issue 42 of `R`, and a claim on issue 42 of `R` does not reserve it.
- The id of a claim is the run id in the `run=` field of its claim marker.
- The ref name names a state and an issue, not a claim. Two claims of one state, one after the other, use the same ref name. So a ref never proves which claim it serves.

### The holder of an issue

- Read every claim and released marker of the issue with `tracker:list-claim-markers`. It prints them oldest first.
- The definitions of the holder, a matching released marker, a stray released marker and the order of two markers of the same second are in `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`. The runner applies them in every read of "the newest claim or released marker".
- `tracker:read-newest-claim-marker` prints only the newest line. When that line starts with `CLAIM `, it is the newest claim marker. When it starts with `RELEASED `, run `tracker:list-claim-markers` and check that it matches the newest claim marker before it.

### Release only your own claim

- A release names the claim that it ends. Its `run=` field is the run id of that claim. A takeover posts the released marker with the reason `lease-expired` and the run id of the old claim.
- Before the first write of a release, read the claim markers. The delete of the ref and the released marker are the two writes. Then take the first case that holds:
  1. A released marker with your run id matches your claim: your release is done. Write nothing. A retry after a lost response gives no second released marker.
  2. The newest claim marker is your claim: delete your ref, then post the released marker with your run id. This holds also when your lease ended and no other run took the claim.
  3. The newest claim marker is the claim of another run: your claim ended. Delete no ref and post no marker. The ref has the same name and serves that claim. The outcome is `ownership-lost`.
- A run can take your claim over between your read and your delete, when your lease ended. Then your delete removes its ref, and your released marker is stray: it ends nothing.
- At each beat, the holder reads its claim ref with `vcs:list-remote-claims`. When the holder is your claim and your ref is gone, create the ref again. When that create is refused, read the claim markers again and follow the holder.
- Sample: run A holds `claim/red-<n>`, and its lease ends. Run B posts the released marker `lease-expired` with A's run id, deletes the ref, creates it again and posts its claim. A replays its release. Its read shows B's claim as the newest claim marker: case 3, A writes nothing. B stays the holder.
- Sample: in the same race, A's delete and A's released marker land after B's claim. The released marker names A's run, and the newest claim marker before it is B's claim: it is stray. B skips it at its next beat and stays the holder. B finds its ref gone and creates it again.
- Sample: A releases, and the response of the post is lost. A retries the release and reads the markers. A released marker with A's run id matches A's claim: case 1. The history holds one released marker.

### One lease for each issue

- An issue has one lease in all states together, as the claim holder file defines it. The runner applies it in these steps.
- Before the create of your claim, read the holder. When it is a claim of another run, in any state, take the next line of the pick list.
- After a delete of a ref of another run: when a claim marker of that state is newer than your read before the delete, leave the ref. It serves that claim. Take the next line.
- After your create succeeds and before you post your marker, read the stage label and the claim markers again. When the label is not the state of your claim, or the holder is a claim of another run in any state, delete your ref, post no marker, and take the next line. Your create made that ref, so it goes.
- A ref of another state with no live claim marker behind it does not block your claim. When its state has no claim marker at all, it is a ref that waits for its marker, or a quarantined ref. The check after its own create gives a waiting ref back, because only one state is the state of the label.
- When two live claims of two states stand on one issue all the same, the newest claim marker holds. The other run follows the rules of claiming work for a claim of another state.
- Sample. A green worker gets a green line for issue 42 from an old pick. Its read before the create shows the RED claim: it takes the next line. When it created `claim/green-<n>` before that read, the read after the create shows the RED claim. It deletes `claim/green-<n>` and posts no marker. The RED run stays the holder.
- Sample: issue 42 of the upstream repository has a claim ref of its own. The green worker reads only `R`. That claim does not block issue 42 of `R`.

## The refs that go

- The refs that go, and the run that deletes each one:
  - Your own ref, at your release, in case 2 of the release.
  - Your own ref right after your create, when the check after the create gives the claim back.
  - Your own ref when your claim ended and the holder is a claim of another state.
  - An expired ref, in a takeover.
  - A released ref, after the wait and the second read.
  - A quarantined ref, by a person.
- Each other ref stays.
- Sample: the ref `claim/red-<n>` appears, and the issue holds no red claim marker. Run W has a pick line that ends with `(free claim ref: delete it, then claim)`. W sorts the ref as ambiguous. It deletes nothing and takes the next line. One minute later the creator posts its claim marker. The ref is owned now, and the next pick skips the issue as claimed. When no marker comes, the ref stays and the heal pass lists it.

## List your candidates

- You choose your own item from your own pick list. No agent and no note gives you an item. Two workers can see the same lines. Only the claim decides who gets a line.
- Sample. You claim #<n>.
- Sample: a worker whose prompt names only red skips a line in green.
- The runner runs `pick:next` once for the free slots of its machine, with the agent id and the model of each slot. It adds every state and `decide` to the args (`PICK_STATES` in `ze-factory/domain/claims/src/pick-states.ts`). A run without `decide` lists no decision issue. A worker of the runner does every state, with one exception: the config key `decide.excludedModels` in `ze-factory/config/ze-factory.json` is a list of model ids (default empty, no cap on the count; each id is an exact model id or a family word such as `haiku`, and matches `^[A-Za-z0-9._:-]{1,100}$`; a wrong value is a `UsageError` that names `decide.excludedModels`). A slot whose model id is in the list gets the states without `decide` (`statesOf` in `ze-factory/domain/claims/src/pick-states.ts`), so the pick tool lists no decision issue for it and the runner reads no board data for that state. Its other states stay. The list changes nothing in the vendor rules: another model of the same vendor still gets the decide line. The start summary prints `Decide: these models take no decision: <list>` when the list is not empty.
- A line that ends with `(your claim: continue at its step)` is a claim of your slot. It can belong to this run, to an earlier run that paused, or to an earlier run that is still alive. The run id of its claim marker decides, as the section "The lease of another run of a slot" below says. Such a line means your slot holds the item: take no other line of the list. When that section makes the outcome `idle`, end the run with no trace note. When that section says that the claim ended (a `trace` or `released` marker with its run id), the line is no claim of your slot: treat it as any other line, with the checks below, also when its state is not yours.
- Otherwise take the first line. Claim its issue in the state that the line names. The tool puts the lines in the pick order, also across states. No active file lists that order: do not search for it, and do not use a file under `ai-sdlc/inbox/`.
- When the claim is refused, take the next line. Do not delete the ref that refused you, also when no live claim marker stands behind it, for example when the newest marker is a `released` marker. Another worker can be between its ref and its marker (the section "Claiming work" above). You delete the ref of another run only in a take-over of an expired claim. A ref behind a released claim goes only as the section "Sort a claim ref" says for a released ref: after the wait and the second read.
- The pick tool runs for minutes, so a line can be old. Before the claim, read the stage label of the issue and run `tracker:read-newest-claim-marker`. When the label is not the state that the line names, or the marker is a live claim of another worker, take the next line. A live claim with another run id is the claim of another run, also when it has your agent id: on a line without the `(your claim: continue at its step)` end, treat it as the claim of another worker. A `released` marker that matches the newest claim, or a claim marker with a lease in the past, is no live claim. A stray `released` marker changes nothing: claim the line, also when its claim ref is gone. The stage of that marker does not matter: claim in the state of the stage label, also when the marker names another stage, for example a `released` green marker after a dispute moved the issue to red. Do not run the tool again for one old line. When every line is old or refused, run the tool once more, with the flag `--no-cache` in its args: without it, the second run can serve the same cached lines. A line is old when a check before the claim skips it, for any reason: a changed stage label, a live claim, an open blocker, a `released` marker with the reason `blocked` while a decision issue that blocks the item is still open, or your own verdict or vendor. A `released` marker with the reason `blocked` and no open blocker does not make a line old: see the bullets below. Lines that the tool read from its cache count the same. When that second list gives no line either, there is no item.
- The pick tool can list an issue with an open blocker that is no decision issue. Before the claim, run `tracker:list-dependencies` on the issue. When it prints an open issue without the label `tracker.labels:kind-decision`, take the next line. In a review state, any open blocker skips the line (`ai-sdlc/common-knowledge/claiming/pickable.md`).
- A line in plan, red or green can have an open decision issue as its blocker: the author states ignore it (`ai-sdlc/common-knowledge/claiming/pickable.md`). Read the newest `claim` or `released` marker of the line. When it is a `released` marker with the reason `blocked`, and a decision issue that blocks the item is still open, an earlier worker found that the next step needs the picks of that decision. Take the next line. Any open decision issue that blocks the item counts, also one that the release does not name, and also when the decision that the release names is answered. Do not claim it to read it again.
- A `released` marker with the reason `blocked`, and no open issue blocks the item: the earlier worker did not record the cause. Do not skip the line for this. Claim it as usual. When the run reaches the same cause, its result records it as the blocked cases of `ai-sdlc/common-knowledge/team-tools/work-order.md` say: it files the decision and adds the dependency. The same holds when the marker names an open owner question (`Q<n>`) and the item has no `tracker.labels:waiting-on-a-person` label: claim it. When the question still has no answer, the result of the run adds the label, as the same blocked cases say, and the pick then skips the item. Do not skip the line with no claim. To tell whether the question has an answer, find the issue of the question with `tracker:find-question`: an answered question has the title `Owner decision Q<n> (DL-<m>): …`. Then run `tracker:read-newest-decision-marker` on the issue that asked it: an `ANSWER` marker newer than the question answers it. An `ANSWER` marker does not name the question id, so a text search for `ANSWER Q<n>` finds nothing.
- A line in plan, red or green: when you wrote a review verdict with findings on the item, in any review stage, take the next line. A red-review verdict with findings excludes you from the green line too. You may not author the next round (`ai-sdlc/common-knowledge/claiming/what-you-may-work.md`). Your own author markers, for example a `PLAN READY` marker of an earlier round, do not skip the line: the author of a round may take the next round of that stage. A line in green: take the next line also when `ai-sdlc/common-knowledge/claiming/what-you-may-work.md` forbids you the code (a contributor of the tests). Make these checks before the claim create, on every marker of the item, not only on the newest marker. The pick tool can list such a line. The verdicts of red review and code review are on the PR, the plan verdicts on the issue: read the comments of both, on all pages, with `tracker:read-issue` and `tracker:read-pr`.
- A line in merge whose PR is already in the merge queue: claim it as any other line. The route `ai-sdlc/routes/in-merge.md` checks the head and the queue entry, and releases with the reason `waiting`.
- A line in plan review, red review or code review: before the claim, read the snapshot of the item and apply `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`. When it says that you may not review, or when it cannot tell, take the next line. Every author marker is on the issue, also `RED READY` and `GREEN READY`. On a verify-only or delivered issue in plan review, the `VERIFIED` marker is the author marker. The pick tool can list such a line. When every line of the list is skipped for this reason, run the tool once more with the same states and `--limit 20` in its args, and take the first line that passes the checks: the default list shows only 5 lines, and the reviews that you may take can stand after them. When that list has no such line either, run the tool once more with `--states` set to your other states only, and take a line of that list. It is not an "old or refused" list. When every line of the list is skipped, some because you may not review them and some for another check, the two follow-up runs are one run: run the tool once more with the same states, and with both `--limit 20` and the flag `--no-cache` in its args. Take the first line that passes the checks. Do not narrow `--states` to one state first.
- A slot asks the pick tool for 20 lines. When it can claim none of them and the list was full, it asks for twice as many and walks the new lines only, until it claims a line or the list ends. With `--first` it asks for the whole list at once. A slot reads at most 40 new snapshots in one tick (config key `claimWalk.freshReads`). One snapshot is about three tracker calls. A snapshot that another slot read in the same tick is free. At the cap the walk ends, and the next pick of the slot goes on behind the refusals that it kept. The code is `ze-factory/domain/claims/src/serve-slot.ts`.
- The runner keeps a refusal that the markers of an item cause for one worker (an independence rule, the vendor rule, a marker that the rules cannot read). It does not read the item again for that worker for 30 minutes, or until the issue, its pull request or its head changes. A kept refusal reserves no line. The code is `ze-factory/domain/claims/src/candidate-refusals.ts`.
- When the rules cannot tell who may work an item, the runner writes one warning and one event `line-unclear` for the item and the cause. A person repairs the marker.
- The pick tool applies the same-vendor reviewer line of the models file, as the check before the claim does. A worker of a vendor that the line names gets the plan reviews, the red reviews, the code reviews and the merges of work of its own vendor, with no flag. The level of such a review is `same-vendor`. It never gets the review of its own work. The two checks must give the same answer: a line that only the pick tool refuses reaches no slot and leaves no event.
- The walk of a slot reads the snapshots of its first 5 lines at once, before it checks the first line. A line that the cheap skips drop, or that a work-in-progress limit holds, is not read. A read that failed marks only its own line. The claim of a line still reads the markers again after its write, so an old snapshot cannot give a double claim. The code is `ze-factory/domain/claims/src/candidate-prefetch.ts`.
- The snapshot of a line reads through the shared view of the tracker (`sharedOf` in `ze-factory/contracts/ports/src/tracker.ts`). Two slots that read the same line in one tick cause one call. The claim itself reads with the plain view, so its checks after the ref create never take a shared answer (`docs/runner/effects-and-writes.md`, the section "Tracker budget: shared reads of a tick").
- A line that ends with `(free claim ref: delete it, then claim)` has a claim ref with no live claim marker of its state. Sort the ref first, as the section "Sort a claim ref" below says. An expired ref goes in a takeover, and a released ref goes after the wait and the second read. An ambiguous ref stays: take the next line. For an expired ref, run `tracker:read-newest-claim-marker` immediately before the delete: a claim marker can come seconds after the pick tool read the ref. When it is a live claim of another worker, do not delete the ref and take the next line. An old claim with your agent id and another run id is no different: its lapsed lease ends it (the section "The lease of another run of a slot" below). A process of that run can still work in its worktree: do not use that worktree, and make your own with the suffix `-2`. Take the expired claim over: post the released marker `lease-expired` with the run id of the old claim, delete the ref, then claim. When the ref is already gone (another worker or the sweep deleted it), claim at once. Every claim ref points at a commit of main, so its sha does not tell an old ref from a new one. After the delete and your create, run `tracker:read-newest-claim-marker` again before you post your marker. When a claim marker of another worker is newer than the marker that you read before the delete, that worker made the ref that you deleted. Post no claim marker and leave the ref: it has the same name and now serves that claim (the section "Claiming work" above). Take the next line.
- A hand-off releases the claim before the label swap, and a planner files a new issue before its `PLAN READY` and its swap. So a line can be seconds before its swap. When the newest claim or released marker is a `released` marker with the reason `handoff` and the stage label still names the state of that claim, or the issue is less than one minute old and has no claim marker: wait one minute and read the stage label again. When it moved, the line is old. When it did not move, claim the line: the route of the state finishes a missed swap.
- A check before the claim whose read fails makes the line a rejected candidate: take the next line (`ai-sdlc/common-knowledge/failures/failed-reads.md`).
- When the tool prints that no item is free, or every claim is refused, there is no item.
- The runner lists no issue by hand. No agent gives a slot an item. Only an order of a person to the runner puts an item first.
- After a run of an item that ended as failed, that the cap bound cut, with no model work or with the stage label of the item unchanged, the runner of that machine waits `limits:item-cooldown` before it claims the item again.
- A run that a person stopped (a drain or a stop now) ends as `stopped` with the cause `stopped-by-a-person`. It sets no cooldown and counts as no failure. The item is free at once. A run that the cap bound cut also ends as `stopped`, but with the cause `cap-drain-timeout` (`limits:cap-drain`, `ze-factory/domain/director/src/loop-cap-drain.ts`). That run sets the cooldown and counts as one failed try of the model. It adds nothing to the failed-runs of the slot and of the runner, because the runner cut it. Its trace has the class `cap-stop`.
- A change that arrives during a stop now ends in the same way: `stopped`, `stopped-by-a-person`, with no gate run. The work stays in the worktree for the next run. It ended as a failed run before, and two stops closed an item for 24 hours. A drain does not end the run: the change goes on to its gates and its hand-off.
- After two failed runs of an item within `limits:item-failure-window`, the runner of that machine does not claim the item again until that time has passed or the stage label of the item moves. A new start does not reset the count. The skip line says `failed 2 runs in 24 hours, pickable again at <time>`. The time runs from the newest failed run of the model. A failed run that comes after the window has passed starts the count again at 1.
- The runner counts the failures of the model apart from the failures of the agent-director. A failure is a failure of the agent-director when the runner or the machine made its cause, not the model. The list is `DIRECTOR_SIDE_CAUSES` in `ze-factory/contracts/model/src/director-fault.ts`. It has the launch, worktree, prepare, run folder, snapshot and order causes, `release-unknown`, `self-check-failed` (the self-check could not run), the failure classes of the tracker such as `outage` and `rate-limited` (not `invalid-transition`), a gate failure that the gate tool made (`gate-failed: git…`, `gate-token:`, `gate-output:`) and a dialog that blocked a session at its launch.
- Every other cause counts against the model. This holds for `effect-refused`, `invalid-transition`, `no-result`, `release-not-clean`, `session-pushed`, a dialog that blocked a session that already worked (`blocked-dialog-running`) and each cause that the model wrote.
- Each failure of the agent-director adds 1 to the director count of the item. Each failure of the model adds 1 to the model count. The two counts are separate. Each run end has a class: `model`, `environment`, `person` or `none` (`runEndClassOf`). Only the class `model` adds to the model count, to the failed runs in a row of the slot and to the window of the runner. The class `environment` adds to the director count and to the environment window of the runner, and it gives the item the cooldown of `limits:item-cooldown` for its class. The class `person` counts nowhere. A run that ended as `blocked`, or that a person stopped, adds to neither. A run that the cap bound cut adds 1 to the model count.
- A transient cause sets the cooldown and adds no count. The list is `TRANSIENT_CAUSES` and `TRANSIENT_PREFIXES` in `ze-factory/contracts/model/src/director-fault.ts`: `outage`, `rate-limited`, `died`, `session-lost`, `stale`, `provider-wait`, and the causes that start with `ownership-unknown`, `continue-refused` or `environment:`. A worker ends with `environment:` when its own work met a fault of the machine that no change of the tree can repair, for example `environment: EPERM on ::1:3000`; the trace class is `environment`. A tracker outage or a lost session is not a failed try of the item.
- Only the model count at 2 skips the item. The director count never skips an item: it makes the cooldown longer (5 minutes, doubled by each end of that item in the same stage, at most 4 hours). The runner holds work by its causes instead (`docs/runner/start-and-stop.md`, the section "Caps, breakers and holds"). A 403 on the read of one item skips that item (`permission-denied`). A 403 that a probe confirms holds the runner with the cause `permission`.
- The counts live in the cooldown record of the state file. The record keeps `failedAt` (the time of the newest counted failure) and `stage` (the state of the run at that failure). The director count keeps its own `at` and `stage`. It ages with `limits:item-failure-window` as the model count does. It clears when the stage label moves, also when a person or another machine moves it, and when a run of the item ends with an outcome that is not `failed`. A failed run with a transient cause adds nothing to the failed runs in a row of the slot, so an outage never trips a slot. A new start keeps the model count while `failedAt` is younger than `limits:item-failure-window`. A `failedAt` later than the start counts as the start. Otherwise it clears the count. A record with no `failedAt` has no count. Each start clears the director count. The claim step treats the model count as 0 when the state of the pick line differs from `stage`, so a stage label that a person or another machine moved frees the item at once, also under `--only`. The cooldown of `limits:item-cooldown` still holds. A run of this runner that moves the stage label clears the model count too, except when it failed or its cause is one of the agent-director.
- The state file has the version 3. Version 3 only adds optional fields to version 2, so the runner reads a version 2 file as version 3 and writes version 3 at its next write. A file with a version below 2 stops the start with the text that names an older runner. A file with a version above 3 stops it with the text that names a newer runner. Only a rollback to an older runner needs the file deleted: delete `state.json` in the runner home before that start, because the older runner cannot read the version 3. Version 3 now has the optional fields `failedAt` and `stage` in a cooldown record, and `at` and `stage` in its director count. Each claim tick clamps a `failedAt`, an `until` and an `at` that lie in the future to the time of the tick, with the cooldown and the window of the limits file, and drops the records that are dead. A runner older than this change refuses a file that has them: a rollback to such a runner needs `state.json` deleted too.

## WIP limits: the check before a held line

The pick tool sorts held lines last, but its lines do not say which line is held, and its list can be old. The runner decides the hold itself in `walkLines` (`ze-factory/domain/claims/src/candidate-walk.ts`):

1. The runner reads the board once for the tick and reads the limits `wip-plan` and `wip-code` from the limits file. An invalid limit holds the line: see the section on valid limits.
2. For each line in the pick order it counts the guarded stages on that board. Below the limit, the line is free: the runner checks and claims it.
3. At the limit or above it, the line is held. The runner does not run the pick tool again. It keeps the held line and goes on with the next lines.
4. After every line that is not held is tried, the runner tries the held lines in their order. The hold is soft: a held line is better than no work. This holds over all pages of the list: the runner gives its limits to the pick tool, which sorts the held lines behind every line that is not held. An invalid limit counts as reached there.

- An invalid limit writes the event `limit-invalid` for the line.
- The board is the one read at the start of the tick. Two workers can pass the check at the same moment, and a stage can go one item over its limit. That is accepted: the limit is soft.

## Flow limits: open PRs and approved plans

- The key `flow` of the config holds three limits (`ze-factory/domain/claims/src/flow-cap.ts`): `maxOpenPrs`, `softOpenPrs` and `planBuffer`. 0 turns a limit off.
- The count of open PRs is every open PR of the repository on the board of the tick, plus each issue in red that has a claim ref and no PR. So the PRs and the red claims of other machines count too.
- At `maxOpenPrs` a line of plan, plan review or red on an issue with no PR is skipped with the code `flow-limit`, in the first pass and in the pass of the held lines. The other lines go in the order of the latest stage first.
- At `softOpenPrs` such a line goes to the held lines.
- At `planBuffer` a new plan is skipped. The count is the issues in red with no PR and no claim ref.
- A line with a PR, a line with the priority hotfix or P0, and the own claim of the slot are never stopped. A stop of a line with a PR would keep that PR open for ever.
- Two slots of one tick cannot pass the maximum together: a red that a slot tries counts from that moment. Two machines can pass it by the claims that both make between two board reads.
- An orphan claim ref of a red with no PR counts until a person or the cleanup removes it.
- The walk of a slot leaves the stopped lines out of the pick list, so it does not read their comments (`ze-factory/domain/claims/src/flow-page.ts`). At `maxOpenPrs` the slot asks for its whole list at once, so the latest stage comes first over the whole list and not only over its first page.
- A stop by a limit is never kept as a refusal. When the count falls, the next pick of the slot can take the line.
- The ahead pass and the dry run use the same check.

## WIP limits: an invalid limit

- The runner names an invalid limit in the trace note of the run, as a `stop` line on the limits file. A person fixes the line.

## WIP limits: samples of the check

- The limit of plan review is 15, and 15 issues are in plan review. A planner's list starts with a P2 plan line with no PR. The line is held. The planner runs the pick tool again with `--no-cache`. The new list has a plan review line, which is not held, and the planner's states include plan review: the planner takes that line.
- The same case, and the planner works only plan. The new list has no line that is not held. The planner claims the held P2 plan line.

## Use the pick list

- A line of a claim of the same slot is not ranked: the slot continues it first.
- Take the lines in the order that `pick:next` prints them. Do not sort them again by hand.

## The code of a skip

- Each skip of a candidate has one code and its text. The event `line-skipped` holds both, as `code` and `why`.
- A skip that needs no read (a cooldown, an item that another slot runs, `--only`, `--max-prs`, a kept refusal) writes `line-skipped` once for each item and text in the life of the runner. Two workers that keep different refusals of one item write one event each, also over many ticks. A line that another slot checks in the same tick writes no event. The counts of the pass hold every skip.
- A slot that ends its pick with nothing writes one event `pick-empty`: `lines` is the count of the lines of its list, and `skips` is the count of each code. When the cap on new snapshots ended the walk, `readCap` is that cap.
- The pick list drops an item before the runner sees a line, so `line-skipped` does not name it. The field `reasons` of `pick-empty` holds each reason of the list with its count (`ze-factory/domain/claims/src/pick-refusals.ts`). Many items under `Author and reviewer share a vendor` mean that no line of the start has a reviewer for them.
- The codes are a closed list. A new cause with no code does not build.
- `live-claim`: another worker holds a live claim, another slot of this runner holds or checks the item, a newer claim took over, or another run holds the item after the create.
- `claim-ref`: the claim ref is held or unclear, or a released ref waits.
- `stage-moved`: the stage label is not the state of the line, or the stage label is gone after the create.
- `wait-owner`: the item has the label `wait:owner`. The runner also sets this label itself when it escalates an item (the section "Escalation of an item").
- `blocker`: an open blocker stops the line, or the runner added a dependency from the Depends on line.
- `blocked-decision`: the item waits on an open decision.
- `vendor-rule`: the models policy refuses this vendor for this item. A refusal of every vendor is `unknown`.
- `cooldown`: the item is in its cooldown, it failed too many times in the failure window, or a hand-off or a new issue waits one minute.
- `process-polish`: the item has the label `kind:process-polish`.
- `not-pickable`: the pick tool does not list the item on fresh data, the item is not on `--only`, `--max-prs` is reached, or an independence rule bars this worker, for example it wrote the findings or it is a contributor.
- `unknown`: a read failed, a write failed, the state is unknown, or the rules cannot tell. The rules cannot tell when the asker vendor is unknown or the author model has no vendor, because the item then refuses every vendor.
- `empty-list`: the pick list holds no line for this slot.
- `flow-limit`: the limit of open PRs or of approved plans is full, and the line is new work. A slot writes one such event for each pass and counts each line.

## A gap in the dependencies

- A "Depends on" line in the body that names an open issue with no tracker dependency is a gap: add the dependency with `tracker:add-dependency`, then take the next line of the pick list. A number that names no issue, and a dependency that the tracker refuses as a cycle, are left out with the event `dependency-skipped`: they do not block the item.
- The runner reads two forms of the line (`dependsOnLine` in `ze-factory/domain/claims/src/claim-io.ts`). In the plain form, a line that starts with `Depends on`, each number of the line counts. In the bold form of the issue template, `**Depends on:** #<n>, #<m> · **Blocks:** …`, only the list right after the bold words counts. A number in brackets, in a later sentence or in a later field does not count.

## Hotfix: the check of a push

- A push that is in progress when the emergency arrives finishes. Then the run verifies it: it runs `vcs:read-remote-head` and checks that the remote head is the commit that it pushed. Only then does the run go on.

## Write fence for a work branch

- A push is never forced. So a push lands only on top of the head that the agent built on.
- The `tracker.markers:claim` marker carries the last pushed commit of its holder.
- An agent that takes the item over starts from that commit.
- When a push is refused as not a fast-forward: stop and push nothing.

## Runs: the run id and the beat

- The runner makes the run id. The format is in `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`. It makes the run folder of the run with `vcs:scratchpad-dir` and writes the run id into it. A session never makes a run id.
- A beat edits only the claim comment with the run id of the run. Never beat, release or finish a claim with another run id, also when it has the same agent id.
- The runner beats every 4 minutes on its own timer, not on each tick. The beat reads the markers through the held view of the tracker: the snapshot of the held items, at most `ghBudget.heldEveryMs` (60 seconds) old (`docs/runner/effects-and-writes.md`, the section "Tracker budget: the held snapshot"). The only writes of a beat are the edit of its own lease and the create of its own missing ref. A late edit of the own comment does not make it the newest marker, so it cannot take a claim back. A lost claim is seen at the next beat after the snapshot shows it: at most 4 minutes and the snapshot age, inside `limits:beat`.
- A run in the phase `finishing` beats too, also after a restart. The recovery at start gives it one late beat and a beat loop, and the slot task (`ensureBeat`) starts the beat when the recovery could not read the owner. Two runs get no beat: a run with a stored ending, and a run whose claim is released. Its gates can wait for a lane longer than the lease, so without the beat another runner takes the claim over.
- When the create of a missing ref is refused, the beat reads the markers again from the plain view: the create drops the snapshot of its item. Each own write drops the snapshot of its item, so a beat never reads a snapshot from before its own last edit.
- The lease edit goes through GraphQL when the snapshot gave the node id of the claim comment, and through REST when it did not or when GraphQL fails.

## Runs: the outcomes

Each run ends with exactly one outcome. The outcome sets the release, the worktree and the end of the run. The session names the outcome in its result file. The runner sets `ownership-lost`, `stopped` and `idle` itself, and `failed` for a cause that it finds.

- `completed`: the step closed the issue, or the item needs no more work by any worker. Release with the reason `done`. Remove the worktree. Post the trace note.
- `handed-off`: the run posted a ready marker, a verdict, a `DISPUTE` or a `MERGE WITHDRAWN` marker, or the next step waits on a person, a merge or a check that still runs. Release with the reason `handoff` or `waiting`. A wait for a review always releases: never keep a claim to wait. Remove the worktree. Post the trace note.
- `blocked`: a cause outside the item stops its next step. The run needs a recorded cause for it: a result with no cause is refused. Release with the reason `blocked`, after the effects that record the cause. Remove the worktree when it is clean. Post the trace note.
- `paused`: the next step is still the slot's, and the turn ended before that step is done. Keep the claim and its lease. Do one last beat: it is the checkpoint, with the step and the last pushed commit. Keep the worktree. Post the trace note with `outcome=paused`. Then continue the item in a new run of the same slot, at most `limits:paused-rounds` times. After that the outcome is `failed`.
- `stopped`: a person stopped the runner now, or drained it before the session of the run started. A paused result during a drain ends the same way. The runner sets it, never the session. Release with the reason `stopped`. Keep the worktree. Post the trace note with `outcome=stopped`. When a person stopped it, it sets no cooldown and no failure, and the item is free at once. When the cap bound cut it, the cause is `cap-drain-timeout` and the run counts as one try.
- `failed`: the run cannot do its step, and the cause is in the run, not outside the item. Release with the reason `stopped`, so that the next step is free for any worker. Keep the worktree when it holds uncommitted edits or commits that are not pushed, or when the runner cannot inspect it: the next run of the item resumes in it (`docs/runner/worktrees.md`, the section "A worktree that an earlier run left"). Remove it when it holds none. Post the trace note with the cause. A runner that cannot write any more posts nothing: its lease ends, and a later run takes the claim over as an expired claim.
- `ownership-lost`: the newest `claim` or `released` marker of the item is not the claim of the run. A stray `released` marker does not count. Stop at once. Push nothing, post no ready marker, no verdict and no `released` marker, and delete no claim ref, except the own ref when the newest claim is in another state. Remove the worktree only when it is clean; the local commits stay on the local branch. Post the trace note.
- `idle`: the slot holds no item. The pick list has no free line, every claim was refused, or the only line is a live claim of another run of the slot. Post no claim, make no worktree and post no trace note.

## Runs: an owner that is unknown while the tracker is down

The owner of a claim is unknown when the read of the claim markers fails. The class of the failure decides what the runner does. The list of the classes that wait is `OWNER_WAIT_CLASSES` in `ze-factory/contracts/model/src/owner-wait.ts`: `outage` and `rate-limited`. A timeout of a read is an `outage`.

- An `outage` or a `rate-limited` read does not end the run. The run keeps its result, its session, its worktree, its commits and its `effectsDone`.
- While the owner is unknown, the runner writes nothing on the item and pushes nothing.
- The finish waits with the cause `ownership-unknown: <class>`. The slot stays in the phase `finishing`. The loop logs the event `finish-wait` once, with the cause. For a rate limit the event also names the reset time (`until`), and the finish waits until that time.
- The finish runs again after the wait. The owner gate is its first stage, so the owner is read again before any write. The loop logs `finish-resumed` when the finish gives another answer than a wait.
- When the claim is still the claim of the run, the finish goes on: gates, effects, release and trace. The effects start at `effectsDone`.
- When another run holds the claim, the outcome is `ownership-lost`.
- When a `released` marker with the reason `lease-expired` names the run, the claim ended. The outcome is `ownership-lost`, and the runner claims nothing again in the finish. The item is free for the pick. A later run of the item resumes in the worktree when it holds commits that are not pushed.
- A read in the effects phase that fails the same way ends the effects with the cause `ownership-unknown: <class>`, and the finish waits in the same way.
- The beat does not end the run for these classes. It reads again at the reset time of a rate limit. Without a reset time, the first 2 unknown reads are read again after 30 seconds, and later ones after the breaker wait (`QUICK_UNKNOWN_READS` in `ze-factory/domain/claims/src/beat-memory.ts`). So one lost call holds the beat for 30 seconds, not for 5 minutes. When the lease is near its end, it logs the event `ownership-unknown` once, with `waiting: true` and the cause. A beat that reads the owner again logs `ownership-known`.
- The lease can end while the tracker is down, because the beat cannot write. Another runner, also on a second machine of the same person, can then take the claim over. It posts a `released` marker with `lease-expired` and its own claim. The next read of the waiting run finds that marker, and the run ends as `ownership-lost`.
- When nobody took the claim, the newest marker is still the claim of the run. The read finds the own claim, and the run goes on. The next beat moves the lease.
- A stop now ends a waiting run as `failed` with the cause `ownership-unknown: <class>`. It writes nothing and keeps the worktree. A drain waits for the run.
- Other classes keep the old end: `credentials-lost`, `permission-denied` and `unrecognized`. The beat ends the run with `ownership-unknown: <class>` when one minute of the lease is left, or after 2 reads that name a lost credential. The finish ends the run `failed` with that cause when the lease ended.

- Before the loop sends a follow-up for the first time, it reads the owner once more through the beat when the beat says the owner is unknown (`ownershipNow` in `ze-factory/domain/director/src/loop-owner.ts`). A follow-up that is held after that read waits for the beat. The order itself is sent after a beat of its own, so it does not read again.

## Runs: the fresh reads of a claim through GraphQL

- The check after the ref create reads the issue and its comments in one GraphQL query: the issue, its labels, its last 100 comments with their node ids and `totalCount`, and its blockers (`freshItem` in `ze-factory/contracts/ports/src/fresh-items.ts`). The read after the own post and the read back of the claim read the comments the same way (`freshComments`).
- The query is fresh: it is sent for each read and is never a kept answer. When the query fails, has no item (a partial answer) or the item has no whole comment list (more than 1000 comments, or a failed page), the read goes to REST as before, so no older marker is lost.
- The ownership gate of the finish reads the same way (`docs/runner/effects-and-writes.md`, the section "Tracker budget: the GraphQL reads of a run").

## The lease of another run of a slot

- A pick line that ends with `(your claim: continue at its step)` names a claim with the agent id of the slot. Read the `run=` field of its claim marker.
- Its run id is the run id of the run: the claim is the run's. Go on at its step.
- Another run id, and a `trace` marker with that run id and `outcome=paused` is on the item: that run ended and gave the claim to the slot. Post a new `claim` marker with the new run id and the step of the old marker. Keep the claim ref: it has the same name. Do not edit the old claim comment. Take over its worktree as `ze-factory/docs/runner/worktrees.md` says.
- Another run id, and a `trace` or `released` marker with that run id and any other outcome is on the item: that claim ended. Treat the line as any other line of the pick list.
- Another run id, no such receipt, and the lease is in the future: that run is live. Do not beat it and do not take it over. The slot is `idle`.
- Another run id, no such receipt, and the lease is in the past: take the claim over as any expired claim.
- A claim marker with no `run=` field comes from before run ids. No receipt can name its run, so only its lease decides: live means `idle`, past means an expired claim.
- One exception lets a claim go before its lease ends: a run that beats for two hours with no new commit and no new comment on the item is stuck (`ai-sdlc/common-knowledge/healing/signs.md`). Only the heal process or the runner of its machine stops it.

## A second pass of a missed move

- A later run with an old pick line reads the stage label before its claim. The first pass moved the label, so the line is old: the run takes the next line. It creates no ref and posts no marker.

## Tracker actions of the runner for a claim

- `find-own-claim-comment`: `gh api --paginate repos/$R/issues/<n>/comments --jq '.[] | select((.body | startswith("CLAIM ")) and (.body | contains("worker=<agent id> ")) and (.body | contains("run=<run id>"))) | .id' | grep -v '^$' | tail -1` It prints the REST id of the claim comment of your run, for `tracker:edit-comment`.
- `delete-comment`: `gh api -X DELETE repos/$R/issues/comments/<comment id>` The comment id is the number after `#issuecomment-` in the comment URL. Delete only your own comment.
- `find-own-claim-comment-graphql`: `gh issue view <n> -R $R --json comments --jq '.comments[] | select((.body | startswith("CLAIM ")) and (.body | contains("worker=<agent id> ")) and (.body | contains("run=<run id>"))) | .id' | grep -v '^$' | tail -1` It prints the node id (`IC_…`) of the claim comment of your run, for `tracker:edit-comment-graphql`. It goes through GraphQL.
- `edit-comment-graphql`: `gh api graphql -f query='mutation($id:ID!,$body:String!){updateIssueComment(input:{id:$id,body:$body}){issueComment{url}}}' -f id=<node id> -F body=@<file>` The id is the node id (`IC_…`), not the REST id.
- `delete-claim-graphql`: `gh api graphql -f query='mutation($id:ID!){deleteRef(input:{refId:$id}){clientMutationId}}' -f id="$(gh api graphql -f query='query{repository(owner:"<owner>",name:"<repo>"){ref(qualifiedName:"refs/heads/<claim-ref>"){id}}}' --jq .data.repository.ref.id)"`
- `assign-issue`: `gh issue edit <n> -R $R --add-assignee @me`
- `create-claim`: `gh api repos/$R/git/refs -f ref=refs/heads/<claim-ref> -f sha="$(git rev-parse origin/main)"` HTTP 422 "Reference already exists" means that another agent has the claim. Post the claim marker only when the create succeeded: join the create and the post with `&&` in one shell line, or run them as two calls. A post after a refused create put a false claim over the live claim of another worker.
- `delete-claim`: `gh api -X DELETE repos/$R/git/refs/heads/<claim-ref>` HTTP 422 "Reference does not exist" means that the ref is gone already. That is the end state of the delete: no failure, no retry and no `stop` line. Go on with the next step, for example the released marker of the release step.
- `read-newest-claim-marker`: `gh api --paginate repos/$R/issues/<n>/comments --jq '.[] | select(.body | test("^(CLAIM|RELEASED) ")) | "\(.html_url) \(.created_at) \(.updated_at) \(.body | split("\n")[0])"' | grep -v '^$' | sort -k2,2 | tail -1` It prints the newest claim or released marker of issue <n>. The sort on `created_at` makes the newest line the last one, also when the pages come back in another order. No output means that the item has no claim or released marker. When the item does have one, the call was refused: run `tracker:list-comment-authors-graphql` and take the newest `CLAIM` or `RELEASED` line by its time. `updated_at` is the time of its newest beat. Without `--paginate` the call reads only the oldest 30 comments, and an old marker looks like the newest.
- `find-claim`: `gh api repos/$R/git/matching-refs/heads/claim/ --jq '.[].ref | select(endswith("-<n>"))'` It prints the claim refs of issue `<n>`, in any state.
- `list-claim-markers`: `gh api --paginate repos/$R/issues/<n>/comments --jq '.[] | select(.body | test("^(CLAIM|RELEASED) ")) | "\(.created_at) \(.id) \(.html_url) \(.updated_at) \(.body | split("\n")[0])"' | grep -v '^$' | sort -k1,1 -k2,2n` It prints every claim and released marker of issue <n>, oldest first, in any state.

## Version control action of the runner for a claim ref

- `list-remote-claims`: `git ls-remote <pinned url> 'refs/heads/claim/*'`, made by `remoteRefs` of the git port as `git-calls.md` says. It lists the claim refs through git, not through the tracker API, so it works while the tracker refuses reads.

## Tracker action of the runner for a comment

- `edit-comment`: `gh api -X PATCH repos/$R/issues/comments/<comment id> -F body=@<file>` The comment id is the number after `#issuecomment-` in the comment URL, not a GraphQL node id (`IC_…`). `read-issue` gives node ids and no URL.
- The checks of a PR are done when no check still runs. A check that ended holds its conclusion, such as `success` or `failure`. A code review is free only when the checks are done.
- With `--any-reviewer`, the pick rule also offers a review to a worker of the vendor of the author. It never offers a worker the review of its own work. The flag lifts the vendor rule for the plan review, the red review and the code review only. The merge of work of the own vendor stays refused. A review that such a worker does under the flag has the level `waived`, the worst level. It counts only in a run that was started with `--any-reviewer`. A `waived` verdict of an earlier run does not count as a review in a run without the flag, and it is no grant.

## Sort a claim ref

- The runner sorts a claim ref by a fresh read of the claim markers of its issue. It looks at the claim markers of the state of the ref.
- Owned: the newest claim marker of that state is the holder. The ref serves it. Only the run of that claim deletes it, at its release.
- Expired: the issue has no holder, and the newest claim marker of that state has a lease in the past and no matching released marker. Only a takeover of the expired claim deletes the ref: the runner first posts the released marker `lease-expired`, then deletes the ref, then creates its own.
- Released: the newest claim marker of that state has a matching released marker after it. The ref goes like an expired ref: the runner reads the claim markers, waits one minute, and reads them again. When no newer claim marker of that state came, it deletes the ref, creates its own, and checks after the create.
- Ambiguous: any other ref. That is a ref of a state with no claim marker at all.
- A late claim marker of that state makes an ambiguous ref owned. Its live claim reserves the issue.
- An ambiguous ref is quarantined. The runner deletes it never, also not on a pick line that ends with `(free claim ref: delete it, then claim)`. It takes the next line of the pick list.
- A ref `claim/job-<job>` is the lease ref of a single-job slot, not a claim of an item. It names no state and no issue: the sort of refs skips it.

## Hotfix preemption

- An emergency is an issue with the effective priority `tracker.labels:priority-hotfix`.
- An emergency does not stop a step that is in progress. No run stops, pauses or releases its item to take an emergency. No other role stops a run to make room for one.
- A push that is in progress when the emergency arrives finishes. The runner verifies each push, and only then does the run go on.
- A worker holds at most one item. The run finishes its item to its outcome. It does not claim the emergency beside its item.
- The next safe selection is the first pick of the slot at which the slot holds no claim. A slot that ended its run as `paused` still holds its claim. Its next run continues that claim to its outcome first.
- At the next safe selection, the emergency is the first line among the issues with no open PR: its effective priority is the highest, and it is never held. A line with an open PR still comes before it, as `ai-sdlc/common-knowledge/claiming/pick-order.md` says.
- The first worker whose states include the stage of the emergency claims it there. Every other worker then finds a live claim and takes its next line.
- A worker whose states do not include that stage does not take the emergency.

## Finish before start

- The runner takes a new issue, one without an open PR, only when no open PR has work that the slot may do.
- That work is one of these:
  - Fix a failed check, a conflict with the main branch, or an ejection from the merge queue.
  - Answer review findings or a dispute.
  - Review tests or code that wait for review.
  - Queue a merge-ready PR.
- It takes such a PR, also when another agent started it.
- The writer of the tests and the implementer may take repair work on a PR whose tests they did not write.
- New issues wait until every open PR moves or waits on a person.

## The pick tool and the states of a decision

- The pick tool is the package `ze-factory/support/pick`. It reads the labels, the GitHub dependencies, the claims and the markers in the tracker. It applies the rules of what is pickable and the pick order. The runner calls it as a library, through `pickBoardSource` in `ze-factory/adapters/tracker-github/src/board-source.ts`, and applies the rules of what a slot may work on top of it.
- The tool reads the claim ref, not the claim markers. It can list an item, or print `free claim ref: delete it, then claim`, while a claim marker of another agent is live. The runner reads the newest claim or released marker of the item before a claim.
- The tool deletes no ref. It prints `free claim ref: delete it, then claim` for each claim ref of the line's state that has no live claim marker of that state: an expired claim, a released claim, or no claim marker at all. It reads only the markers of the line's state, so it lists a line while a claim of another state is live. It ends a claim at each newer released marker of that state, also a stray one. It hides a review line whose verdict is newer than its author marker, also when the label swap was missed. Two cases keep such a line in the list. In code review, a newest verdict that approves (`VERDICT: APPROVED`, not waived, with no newer `MERGE WITHDRAWN` marker) leaves the item pickable, with the end `(approved: move to merge when the checks pass)`: the review run ended with the release reason `waiting` while the checks of the head ran, and only a later run takes the step `ai-sdlc/responsibilities/code-review/approve-code.md`. The independence rules bar the same workers as for a review, because the claim applies them (`mayWork`). A verdict that asks for changes still hides the line. In plan review and red review, a newest verdict that approves (not waived, with no newer `MERGE WITHDRAWN` marker) while the stage label is still the review stage also leaves the item pickable, with the end `(approved: the label did not move)`: the reviewer adds the swap in the same result, so such a line means that a later effect failed and the swap was lost. The route then names the repair line (`write-the-plan-verdict.md` with the row `plan-verdict-swap-repair`, or `review-tests.md`, which sends to `freeze-the-tests.md` with the row `tests-approve`), and that line posts no second verdict. A run of such a line that moves no label sets the cooldown `limits:item-cooldown`. While a check of the PR runs, the line is not listed, and a run that ends `handed-off` with the release reason `waiting` and no moved label sets the cooldown `limits:item-cooldown` (`setsCooldown` in `ze-factory/domain/director/src/finish-state.ts`), so a slot does not take the same waiting item again and again. The runner reads the holder and sorts the ref as the section "Sort a claim ref" says.
- The runner gives the tool the states `plan,plan-review,red,red-review,green,code-review,merge,decide`. For a slot of a model in `decide.excludedModels` it leaves `decide` out. Without `decide` in the list, the tool lists no decision issue.
- A runner started with a list of items lists only those items. A decision issue that is not on the list gives no line.
- `next`: `NX_DAEMON=false pnpm nx run tools-pick:run --output-style=static --args="--worker <agent id> --model <model id>"` It prints at most 5 lines, best first: `#<n> <state> <priority> <pr> <title>`. To see more lines, add `--limit <n>` to the args. One line says when no item is free. To read GitHub again and skip the cache of the tool, add `--no-cache`. To take only some states, add `--states <state>,<state>`. The node form takes the same flags: `node ze-factory/support/pick/src/main.ts --models ai-sdlc/repository/config/models.md --worker <agent id> --model <model id> --states <state>,<state>`. The flag `--models <file>` names the file whose vendor line the tool reads; without it no model has a vendor and the tool takes each model id as its own vendor. The Nx form passes the flag for you. It needs the built kernel. The tool reads the token from its environment: without `GH_TOKEN` or `GITHUB_TOKEN` it fails with `pick: no GitHub token`. A run that fails gives no list, and a failure is not "no item": only the line that no item is free means that there is no work. The first run in a new worktree builds the tool and can take 11 minutes. Do not wrap it in `timeout`: the host has no such command.

- One rule maps a pull request to an issue, for the pick tool and for the stage rebuild: the head of the PR is a branch of this repository (a PR from a fork maps to no issue and gets no stage label), the body names the issue, and the branch is `issue-<n>` or the author is trusted. With two open PRs for one issue, the PR on the branch `issue-<n>` wins, else the lowest PR number. The code is `issueOfPull` and `pullsByIssue` in `ze-factory/support/pick/src/model.ts`.
  - The body names an issue with a line that holds only `Closes #<n>`. Line 1 wins. When line 1 is another text, all such lines outside code blocks must name one issue; with two issues, the PR belongs to none (`closesLineOf`). A worker still writes the line as line 1. Why. On 24 December four green runs ended as `blocked`, because an adopted PR had its closing line near the end: the order named no PR and no verdict (#4005). The proofs are PK-81 and PK-149 to PK-152.
- The pick tool reads the vendor of a model from the line `Find the vendor by the start of the model id` of the models file, not from a list of its own. Its flag `--models <file>` names the file, and the Nx target `tools-pick:run` passes it. The runner reads the models file once at its start. A change of the file during a run takes effect at the next start.
- A decision issue that blocks an item does not block it for a model: a blocker with all three labels `kind:decision`, `stage:approval` and `decided-by:models` (`MODEL_DECISION_LABELS` in `ze-factory/support/pick/src/model.ts`) is a decision, and the line stays in the list.

## Escalation of an item

- The runner sends an item to a person in three cases. The item has `item-escalation` failed runs of the model in one stage within the window (`limits:item-escalation`). One review stage of the item holds `review-rounds` verdicts that request changes, or the item holds that many `DISPUTE` markers, after the newest escalation marker of the stage (`limits:review-rounds`). The disputes count after the newest escalation marker of any stage. The item has two stage labels.
- An escalation has two writes: the label `wait:owner`, and one comment with the first line `NEEDS-HUMAN`. The first line is `NEEDS-HUMAN escalation stage=<s> runs=<n> window=<d>d`, or `NEEDS-HUMAN stage-conflict labels=<a>,<b>` for two stage labels. After a post whose answer is unclear, the runner reads the comments back, and a comment with the same text that stands is not written again.
- The stage conflict and the label `wait:owner` are read first. The count of failed runs is checked after the holder, the race and the blocker checks. The skip code of an escalated item is `wait-owner`, until a person removes the label.
- Only a run with a model-side cause counts. A run that ended by a transient cause or by a cause of the agent-director does not count (`TRANSIENT_CAUSES` and `DIRECTOR_SIDE_CAUSES` in `ze-factory/contracts/model/src/director-fault.ts`, seen through the trace class of the cause). A cause of the runner, such as a broken gate tool or a lost session, is no fault of the item.
- A failed label write is the event `escalation-failed`, and the line is skipped as `unknown`. The next tick tries again. A failed note post is the event `escalation-note-failed`. The label stands, the item is skipped as `wait-owner`, and the note is not posted again.
- After a person removes the label, the count starts again from the time of the newest escalation of that stage.
- The code is `ze-factory/domain/claims/src/escalation.ts`. The event `item-escalated` names the item and the case.

## Tracker action of the runner for a decision marker

- `read-newest-decision-marker`: `gh api --paginate repos/$R/issues/<n>/comments --jq '.[] | select(.body | test("^(QUESTION|ANSWER|MODELS DISAGREE|DECIDED BY MODELS)")) | "\(.created_at) \(.body | split("\n")[0] | split(" ")[0:2] | join(" "))"' | grep -v '^$' | sort | tail -1` It prints the time and the first two words of the newest question, answer, disagreement or agreement marker of issue <n>. It prints no option and no reason of a pick. No output means that the issue has none.
