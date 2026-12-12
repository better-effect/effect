# Merge-ready

("fully ready", person, 3 Dec 2026 12:31, the one guard of a removed step, `ai-sdlc/responsibilities/merge/withdraw-a-merge-that-is-not-ready.md`, `ai-sdlc/responsibilities/code-review/return-a-pr-with-open-threads.md`, `ai-sdlc/responsibilities/merge/queue-a-merge.md`, `ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`, a removed step), all on the current head:

1. every expected check passed and no check failed ("A check failed" above, the same rule as `ai-sdlc/responsibilities/code-review/return-a-pr-with-a-failed-check.md`). For an person merge only, a failed check also counts as passed when a person commented `OWNER ACCEPTS <check> sha=<head>` for that check on that head.
2. a `VERDICT: APPROVED` for this head and `review/verdict` success on it.
3. the PR is ready and not `DIRTY`.
4. zero unresolved review threads, from anyone, bots included. Count every page: `gh api graphql --paginate -f query='query($endCursor:String){repository(owner:"better-effect",name:"<repo>"){pullRequest(number:<pr>){reviewThreads(first:100,after:$endCursor){nodes{id isResolved} pageInfo{hasNextPage endCursor}}}}}' --jq '.data.repository.pullRequest.reviewThreads.nodes[]|select(.isResolved==false)|.id'`. The check passes only when this command exits `0` and prints nothing. A non-zero exit (a failed page, a GraphQL error) fails the check and never counts as zero.
5. no unanswered PR comment or review body: each one that asks a question or requests a change has a later reply that answers it. And no formal "Request changes" review stands: `gh pr view <pr> --json reviewDecision --jq.reviewDecision` exits `0` and does not print `CHANGES_REQUESTED` (DL-400).
