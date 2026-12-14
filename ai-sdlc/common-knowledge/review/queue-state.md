# Queue state

(only in a repository with a merge queue), read from the PR itself: <action>tracker:queue-state</action>. The **attempt start** is the time of the newest `VERDICT: APPROVED` comment for the current head (for an person merge, the newest `READY FOR OWNER MERGE sha=<head>` if it is later). Only events after it count, so a removal from an earlier attempt never counts.

- **Queued:** `mergeQueueEntry` is set. The state of the entry does not change this: `UNMERGEABLE` or `AWAITING_CHECKS` while the PR is open is still queued. When the entry fails, the queue removes it and adds a `RemovedFromMergeQueueEvent`. Until then, wait. Do not return the PR and do not queue it again.
- **Ejected:** the PR is open, `mergeQueueEntry` is null, the head is still the approved sha (a new head is "withdraw a merge after a new commit"), and after the attempt start there is an `AddedToMergeQueueEvent` followed by a later `RemovedFromMergeQueueEvent`. Only this is "return a pr that failed to merge".
- **Awaiting enrollment:** no `AddedToMergeQueueEvent` after the attempt start. It is not an ejection: the code reviewer ("queue a merge") or a person (a removed step) still queues it.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
