# Setup: the tracker

- The tracker is GitHub. The implementation is the `gh` CLI.
- `R` is `better-effect/effect`.
- Could be used in its place: the tracker tools of the session tool (`list_issues`, `read_issue`, `comment_on_issue`, `pull_request_read`).

<actions>

- `tracker.filter-file`: `jq <filter> <file>` Examples: `jq length <file>` counts. `jq -c '.[] | {number, title}' <file>` prints one short line for each item.
- `tracker.list-open-prs`: `gh pr list -R $R --state open --limit 100 --json number,title,headRefName,isDraft,mergeable,mergeStateStatus,reviewDecision,headRefOid,updatedAt,labels`
- `tracker.list-merge-queue`: `gh pr list -R $R --state open --search 'is:merge-queue' --limit 20 --json number,title`
- `tracker.list-issues-in-state`: `gh issue list -R $R --state open --label "stage:<state>" --limit 500 --json number,title,labels,createdAt,assignees`
- `tracker.read-issue`: `gh issue view <n> -R $R --json number,title,body,labels,state,comments`
- `tracker.read-pr`: `gh pr view <pr> -R $R --json number,title,body,isDraft,mergeable,mergeStateStatus,headRefName,headRefOid,statusCheckRollup,comments`
- `tracker.compare-with-main`: `gh api repos/$R/compare/main...<branch> --jq '"behind=\(.behind_by) ahead=\(.ahead_by)"'`
- `tracker.file-issue`: `gh issue create -R $R --title "<title>" --body-file <file> --label "<labels>"`
- `tracker.edit-issue-body`: `gh issue edit <n> -R $R --body-file <file>`
- `tracker.list-new-traces`: `gh api --paginate "repos/$R/issues/comments?since=<UTC time>&per_page=100" --jq '.[] | select(.created_at > "<UTC time>" and (.body | startswith("TRACE"))) | "\(.html_url)\n\(.body)"'` It covers the comments of issues and of PRs. `since` filters on the time of the last edit, so the `created_at` filter is necessary.
- `tracker.list-recent-markers`: `gh api "repos/$R/issues/comments?since=<UTC time>&per_page=100" --paginate --jq '.[] | select(.body|startswith("<MARKER WORD>")) | {issue: .issue_url, url: .html_url, created_at, body}'`
- `tracker.list-polish-issues`: `gh issue list -R $R --state all --label kind:process-polish --limit 5 --json number,state,updatedAt`
- `tracker.list-model-decisions`: `gh issue list -R $R --state all --label decided-by:models --search "<words>" --limit 50 --json number,title,state,labels`
- `tracker.post-comment`: `gh issue comment <n> -R $R --body-file <file>`
- `tracker.edit-comment`: `gh api -X PATCH repos/$R/issues/comments/<comment id> -F body=@<file>`
- `tracker.assign-issue`: `gh issue edit <n> -R $R --add-assignee @me`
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
