# An old "Request changes" review

When the code reviewer posts `VERDICT: APPROVED` and a formal "Request changes" review of an older commit still stands, the reviewer dismisses it. The dismissal comes before the status of the verdict and before the merge-ready checks.

- The effect `dismiss-review` comes after the approving verdict `comment` in the effect list. The runner refuses a dismissal with no approving verdict before it.
- Read `inputs/pr-reviews.json`. Dismiss a review only when all of this is true:
  - its `author` is the account that this run writes as (the login of the runner);
  - its `state` is `CHANGES_REQUESTED`: the runner refuses a review that is already dismissed, and an approving or a commenting review;
  - its `commitId` is not the `headSha` of `inputs/pr.json`. A review of the head commit is never dismissed.
- A request for changes of another account stands. Name it in the verdict, and the status of the verdict is `pending` while it stands.
- Add the effect `dismiss-review` with the `id` of that review as `review`, and a `message`.
