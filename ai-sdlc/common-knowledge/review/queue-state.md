# Queue state

([DL-255](https://github.com/better-effect/effect/issues/1432), only in a repository with a merge queue), read from the PR itself: `gh api graphql -f query='query{repository(owner:"better-effect",name:"<repo>"){pullRequest(number:<pr>){state headRefOid mergeQueueEntry{state} timelineItems(last:50,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{__typename... on AddedToMergeQueueEvent{createdAt}... on RemovedFromMergeQueueEvent{createdAt reason beforeCommit{oid}}}}}}}'`. The **attempt start** is the time of the newest `VERDICT: APPROVED` comment for the current head (for an person merge, the newest `READY FOR OWNER MERGE sha=<head>` if it is later). Only events after it count, so a removal from an earlier attempt never counts.

- **Queued:** `mergeQueueEntry` is set.
- **Ejected:** the PR is open, `mergeQueueEntry` is null, the head is still the approved sha (a new head is "withdraw a merge after a new commit"), and after the attempt start there is an `AddedToMergeQueueEvent` followed by a later `RemovedFromMergeQueueEvent`. Only this is "return a pr that failed to merge".
- **Awaiting enrollment:** no `AddedToMergeQueueEvent` after the attempt start. It is not an ejection: the code reviewer ("queue a merge") or a person (a removed step) still queues it.
