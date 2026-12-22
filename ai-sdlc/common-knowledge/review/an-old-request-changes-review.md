# An old "Request changes" review

When the code reviewer posts `VERDICT: APPROVED` and a formal "Request changes" review of an older commit still stands, the reviewer dismisses it before the merge-ready checks. A review of the head commit is never dismissed.

- Read `inputs/pr-reviews.json`. A review with the `state` `CHANGES_REQUESTED` whose `commitId` is not the `headSha` of `inputs/pr.json` is an old request.
- Add the effect `dismiss-review` with the `id` of that review as `review`, and a `message`.
