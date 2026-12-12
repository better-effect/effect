# Setup: the tracker

- The tracker is GitHub. The implementation is the `gh` CLI.
- `R` is `better-effect/effect`.
- Could be used in its place: the tracker tools of the session tool (`list_issues`, `read_issue`, `comment_on_issue`, `pull_request_read`).

<actions>

- `tracker.create-claim`: `gh api repos/$R/git/refs -f ref=refs/heads/<claim-ref> -f sha="$(git rev-parse origin/main)"` HTTP 422 "Reference already exists" means that another agent has the claim.
- `tracker.delete-claim`: `gh api -X DELETE repos/$R/git/refs/heads/<claim-ref>`
- `tracker.list-claims`: `gh api repos/$R/git/matching-refs/heads/claim/ --jq '.[].ref'`
- `tracker.swap-state-label`: `gh issue edit <n> -R $R --remove-label "<old>" --add-label "<new>"`
- `tracker.list-waiting-on-a-person`: `gh issue list -R $R --state open --label wait:owner --limit 500`
- `tracker.close-as-not-needed`: `gh issue close <n> -R $R --reason "not planned" --comment "Not needed: <verdict link>"`
- `tracker.queue-pr`: `gh pr merge <pr> -R $R --auto --match-head-commit <head sha>` The queue refuses `--squash`.
- `tracker.pr-merge-state`: `gh pr view <pr> -R $R --json mergeStateStatus` `DIRTY` means a conflict with the main branch.
- `tracker.update-branch`: `gh api -X PUT repos/$R/pulls/<n>/update-branch`
- `tracker.review-decision`: `gh pr view <pr> --json reviewDecision --jq .reviewDecision`
- `tracker.unresolved-threads`: `gh api graphql --paginate -f query='query($endCursor:String){repository(owner:"better-effect",name:"<repo>"){pullRequest(number:<pr>){reviewThreads(first:100,after:$endCursor){nodes{id isResolved} pageInfo{hasNextPage endCursor}}}}}' --jq '.data.repository.pullRequest.reviewThreads.nodes[]|select(.isResolved==false)|.id'`
- `tracker.queue-state`: `gh api graphql -f query='query{repository(owner:"better-effect",name:"<repo>"){pullRequest(number:<pr>){state headRefOid mergeQueueEntry{state} timelineItems(last:50,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{__typename ... on AddedToMergeQueueEvent{createdAt} ... on RemovedFromMergeQueueEvent{createdAt reason beforeCommit{oid}}}}}}}'`
- `tracker.list-old-change-requests`: `gh api --paginate repos/$R/pulls/<pr>/reviews --jq '.[] | select(.state == "CHANGES_REQUESTED" and .commit_id != "<head sha>") | .id'`
- `tracker.dismiss-review`: `gh api -X PUT repos/$R/pulls/<pr>/reviews/<review id>/dismissals -f event=DISMISS -f message="superseded by VERDICT: APPROVED ROUND <n> at <sha>"`

</actions>
