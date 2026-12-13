# Setup: the tracker

- The tracker is GitHub. The implementation is the `gh` CLI.
- `R` is `better-effect/effect`. No action sets it. Run `export R=better-effect/effect` in your shell before the first action.
- Could be used in its place: the tracker tools of the session tool (`list_issues`, `read_issue`, `comment_on_issue`, `pull_request_read`). They can refuse with "credential does not grant the issues capability". Then use the `gh` actions. They are no way around a rate limit of `gh`.
- `gh` can lose its keyring token for minutes. Then it calls as an anonymous client and fails with `API rate limit exceeded for <IP>`, HTTP 403 or `Requires authentication (HTTP 401)`, while <action>tracker:read-rate-limit</action> shows requests left. Run <action>tracker:export-token</action> once in your shell; the token then comes from the environment, and later actions and the tools that they start use it. Never print or post the token. The words `API rate limit exceeded for user ID <n>` are another case: the call had your token, and the hourly quota of the shared account is used up. <action>tracker:read-rate-limit</action> can still show requests left and another reset time for some minutes. The token export does not help. REST calls through `gh api` are refused, but the GraphQL forms keep working (4 traces of 13 Dec, 11:34-11:37). Handle it as a secondary rate limit: `ai-sdlc/responsibilities/work/handle-a-refused-write.md`.
- A network error of `gh` (`dial tcp … operation timed out`, `connection reset`, `TLS handshake timeout`) is not a refusal. Run the same call again once. When it fails again, wait one minute and try a last time; then end the run with a trace line.

<actions>

- `filter-file`: `jq <filter> <file>` Examples: `jq length <file>` counts. `jq -c '.[] | {number, title}' <file>` prints one short line for each item.
- `list-open-prs`: `gh pr list -R $R --state open --limit 100 --json number,title,headRefName,isDraft,mergeable,mergeStateStatus,reviewDecision,headRefOid,updatedAt,labels`
- `list-merge-queue`: `gh pr list -R $R --state open --search 'is:merge-queue' --limit 20 --json number,title`
- `list-issues-in-state`: `gh issue list -R $R --state open --label "stage:<state>" --limit 500 --json number,title,labels,createdAt,assignees`
- `read-issue`: `gh issue view <n> -R $R --json number,title,body,labels,state,comments` It returns all comments. A REST call to `issues/<n>/comments` without `--paginate` returns only the first 30.
- `read-issue-state`: `gh issue view <n> -R $R --json state -q .state`
- `read-pr`: `gh pr view <pr> -R $R --json number,title,body,isDraft,mergeable,mergeStateStatus,headRefName,headRefOid,statusCheckRollup,comments`
- `open-pr`: `gh pr create -R $R --title "<issue title>" --body-file <file>`
- `link-pr`: use the session tool's `link_pull_request` action with the PR URL after opening or taking over the PR.
- `list-pr-checks`: `gh pr checks <pr> -R $R --json name,state,link --jq '.[] | select(.state == "FAILURE") | "\(.name) \(.link)"'` The run id is the number after `/runs/` in the link.
- `read-failed-log`: `gh run view <run id> -R $R --log-failed` It prints the log of each failed step of the run. The run id comes from <action>tracker:list-pr-checks</action>.
- `rerun-failed-jobs`: `gh run rerun <run id> -R $R --failed`
- `compare-with-main`: `gh api repos/$R/compare/main...<branch> --jq '"behind=\(.behind_by) ahead=\(.ahead_by)"'`
- `file-issue`: `gh issue create -R $R --title "<title>" --body-file <file> --label "<labels>"`
- `add-sub-issue`: `gh api repos/$R/issues/<epic>/sub_issues -F sub_issue_id="$(gh api repos/$R/issues/<new issue number> --jq .id)"` The value is the REST id of the new issue, not its number. It must go with `-F`: GitHub refuses a `-f` value with HTTP 422 "not of type integer".
- `edit-issue-body`: `gh issue edit <n> -R $R --body-file <file>`
- `edit-pr-body`: `gh pr edit <pr> -R $R --body-file <file>` Read the body first with `gh pr view <pr> -R $R --json body -q .body > <file>`. `gh pr edit` takes no `--jq`.
- `list-new-traces`: `gh api --paginate "repos/$R/issues/comments?since=<UTC time>&per_page=100" --jq '.[] | select(.created_at > "<UTC time>" and (.body | startswith("TRACE"))) | "\(.html_url)\n\(.body)"'` It covers the comments of issues and of PRs. `since` filters on the time of the last edit, so the `created_at` filter is necessary.
- `list-recent-markers`: `gh api "repos/$R/issues/comments?since=<UTC time>&per_page=100" --paginate --jq '.[] | select(.body|startswith("<MARKER WORD>")) | {issue: .issue_url, url: .html_url, created_at, body}'`
- `list-polish-issues`: `gh issue list -R $R --state all --label kind:process-polish --limit 5 --json number,state,updatedAt`
- `list-model-decisions`: `gh issue list -R $R --state all --label decided-by:models --search "<words>" --limit 50 --json number,title,state,labels`
- `list-comment-authors`: `gh api --paginate repos/$R/issues/<n>/comments --jq '.[] | "\(.html_url) \(.author_association) \(.body | split("\n")[0])"'`
- `list-comment-authors-graphql`: `gh issue view <n> -R $R --json comments --jq '.comments[] | "\(.url) \(.createdAt) \(.author.login) \(.body | split("\n")[0])"'` It reads every comment of issue <n> through GraphQL. Use it when the REST form is refused with HTTP 403.
- `list-new-traces-graphql`: `gh api graphql --paginate -f q="repo:$R updated:><UTC time>" -f query='query($q:String!,$endCursor:String){search(query:$q,type:ISSUE,first:50,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{... on Issue{comments(last:100){nodes{url createdAt body}}} ... on PullRequest{comments(last:100){nodes{url createdAt body}}}}}}' --jq '.data.search.nodes[].comments.nodes[] | select(.createdAt > "<UTC time>" and (.body | startswith("TRACE"))) | "\(.url)\n\(.body)"'` It finds the same notes as <action>tracker:list-new-traces</action> through GraphQL. It reads the newest 100 comments of each issue and PR. Use it when the REST form is refused with HTTP 403.
- `post-comment`: `gh issue comment <n> -R $R --body-file <file>` Write the body to a file on disk first. `/dev/stdin` or a pipe can give an empty body, and GitHub refuses it.
- `find-own-claim-comment`: `gh api --paginate repos/$R/issues/<n>/comments --jq '.[] | select((.body | startswith("CLAIM ")) and (.body | contains("worker=<agent id> "))) | .id' | grep -v '^$' | tail -1` It prints the REST id of your newest claim comment, for <action>tracker:edit-comment</action>.
- `edit-comment`: `gh api -X PATCH repos/$R/issues/comments/<comment id> -F body=@<file>` The comment id is the number after `#issuecomment-` in the comment URL, not a GraphQL node id (`IC_…`). `read-issue` gives node ids and no URL; use <action>tracker:find-own-claim-comment</action>.
- `delete-comment`: `gh api -X DELETE repos/$R/issues/comments/<comment id>` The comment id is the number after `#issuecomment-` in the comment URL. Delete only your own comment.
- `find-own-claim-comment-graphql`: `gh issue view <n> -R $R --json comments --jq '.comments[] | select((.body | startswith("CLAIM ")) and (.body | contains("worker=<agent id> "))) | .id' | grep -v '^$' | tail -1` It prints the node id (`IC_…`) of your newest claim comment, for <action>tracker:edit-comment-graphql</action>. It goes through GraphQL.
- `edit-comment-graphql`: `gh api graphql -f query='mutation($id:ID!,$body:String!){updateIssueComment(input:{id:$id,body:$body}){issueComment{url}}}' -f id=<node id> -F body=@<file>` The id is the node id (`IC_…`), not the REST id.
- `delete-claim-graphql`: `gh api graphql -f query='mutation($id:ID!){deleteRef(input:{refId:$id}){clientMutationId}}' -f id="$(gh api graphql -f query='query{repository(owner:"better-effect",name:"effect"){ref(qualifiedName:"refs/heads/<claim-ref>"){id}}}' --jq .data.repository.ref.id)"`
- `assign-issue`: `gh issue edit <n> -R $R --add-assignee @me`
- `create-claim`: `gh api repos/$R/git/refs -f ref=refs/heads/<claim-ref> -f sha="$(git rev-parse origin/main)"` HTTP 422 "Reference already exists" means that another agent has the claim.
- `delete-claim`: `gh api -X DELETE repos/$R/git/refs/heads/<claim-ref>`
- `add-dependency`: `gh api -X POST repos/$R/issues/<n>/dependencies/blocked_by -F issue_id="$(gh api repos/$R/issues/<blocker> --jq .id)"` Issue <n> is then blocked by <blocker>. HTTP 422 "would create a cycle": the reverse link exists (<blocker> is blocked by <n>). Read both lists with `list-dependencies`. When an ANSWER or a SETTLED marker names the order, remove the reverse link with `remove-dependency`, add the link again, and name the marker in your comment. When nothing settles the order, ask a person.
- `remove-dependency`: `gh api -X DELETE repos/$R/issues/<n>/dependencies/blocked_by/"$(gh api repos/$R/issues/<blocker> --jq .id)"`
- `list-dependencies`: `gh api repos/$R/issues/<n>/dependencies/blocked_by --jq '.[] | {number, state, labels: [.labels[].name]}'`
- `read-newest-claim-marker`: `gh api --paginate repos/$R/issues/<n>/comments --jq '.[] | select(.body | test("^(CLAIM|RELEASED) ")) | "\(.html_url) \(.created_at) \(.updated_at) \(.body | split("\n")[0])"' | grep -v '^$' | tail -1` It prints the newest claim or released marker of issue <n>. `updated_at` is the time of its newest beat. Without `--paginate` the call reads only the oldest 30 comments, and an old marker looks like the newest.
- `list-claims`: `gh api repos/$R/git/matching-refs/heads/claim/ --jq '.[].ref'`
- `find-claim`: `gh api repos/$R/git/matching-refs/heads/claim/ --jq '.[].ref | select(endswith("-<n>"))'` It prints the claim refs of issue `<n>`, in any state.
- `export-token`: `export GH_TOKEN="$(gh auth token)"`
- `read-rate-limit`: `gh api rate_limit --jq '.resources | {core, graphql}'`
- `add-label`: `gh issue edit <n> -R $R --add-label "<label>"`
- `swap-state-label`: `gh issue edit <n> -R $R --remove-label "<old>" --add-label "<new>"` `<old>` and `<new>` must differ. With the same label in both, `gh` removes it, and the issue loses its stage.
- `newest-question-id`: `{ gh issue view 730 -R $R --json body -q .body; gh api --paginate "repos/$R/issues/comments?since=<UTC time 3 days ago>&per_page=100" --jq '.[] | select(.body | startswith("QUESTION")) | .body'; } | grep -oE '\bQ[0-9]+' | tr -d Q | sort -n | grep -v '^$' | tail -1` It prints the highest question number in the question queue and in the questions of the last 3 days.
- `list-waiting-on-a-person`: `gh issue list -R $R --state open --label wait:owner --limit 500`
- `close-as-not-needed`: `gh issue close <n> -R $R --reason "not planned" --comment "Not needed: <verdict link>"`
- `queue-pr`: `gh pr merge <pr> -R $R --auto --match-head-commit <head sha>` The queue refuses `--squash`.
- `pr-merge-state`: `gh pr view <pr> -R $R --json mergeStateStatus` `DIRTY` means a conflict with the main branch.
- `update-branch`: `gh api -X PUT repos/$R/pulls/<n>/update-branch`
- `set-verdict-status`: `gh api repos/$R/statuses/<head sha> -f state=<success|pending|failure> -f context=review/verdict -f description="<APPROVED|NOT READY|CHANGES REQUESTED> round <r> by <model id>"` A new status on the same commit and context replaces the earlier one.
- `post-review`: `gh api repos/$R/pulls/<pr>/reviews --input <file>` The file is JSON: `{"commit_id":"<head sha>","event":"COMMENT","body":"<summary>","comments":[{"path":"<file>","line":<n>,"side":"RIGHT","body":"<finding>"}]}`. It submits one comment review with a comment on each line. The review action of the session tool can refuse with "Pass threadId: this MCP client is not running inside a T3 thread": a scheduled run is not inside a thread. Then use this action.
- `review-decision`: `gh pr view <pr> --json reviewDecision --jq .reviewDecision`
- `unresolved-threads`: `gh api graphql --paginate -f query='query($endCursor:String){repository(owner:"better-effect",name:"<repo>"){pullRequest(number:<pr>){reviewThreads(first:100,after:$endCursor){nodes{id isResolved} pageInfo{hasNextPage endCursor}}}}}' --jq '.data.repository.pullRequest.reviewThreads.nodes[]|select(.isResolved==false)|.id'`
- `enqueue-pr`: `gh pr merge <pr> -R $R --disable-auto && gh api graphql -f query='mutation{enqueuePullRequest(input:{pullRequestId:"<PR node id>",expectedHeadOid:"<head sha>"}){mergeQueueEntry{state}}}'` The PR node id is `gh pr view <pr> -R $R --json id -q .id`. It prints the state of the new queue entry.
- `queue-state`: `gh api graphql -f query='query{repository(owner:"better-effect",name:"<repo>"){pullRequest(number:<pr>){state headRefOid mergeQueueEntry{state} timelineItems(last:50,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{__typename ... on AddedToMergeQueueEvent{createdAt} ... on RemovedFromMergeQueueEvent{createdAt reason beforeCommit{oid}}}}}}}'`
- `list-old-change-requests`: `gh api --paginate repos/$R/pulls/<pr>/reviews --jq '.[] | select(.state == "CHANGES_REQUESTED" and .commit_id != "<head sha>") | .id'`
- `dismiss-review`: `gh api -X PUT repos/$R/pulls/<pr>/reviews/<review id>/dismissals -f event=DISMISS -f message="superseded by VERDICT: APPROVED ROUND <n> at <sha>"`

</actions>
