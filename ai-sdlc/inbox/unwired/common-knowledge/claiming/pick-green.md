# Pick order in green

Take the first group that has an item. Inside a group, use the normal pick order.

- Your own PRs with something new since your last push: a `VERDICT: CHANGES_REQUESTED`, `CI RED`, `MERGE CONFLICT`, `MERGE CHECK FAILED` or `QUEUE EJECTED`.
- Any other open PR in `stage:green` that needs repair and has no live claim, when you did not write its tests.
- A PR with approved tests that waits for its implementation and has no live claim, when you did not write its tests.
- Your issues that are free again: `wait:owner` is gone, or the dispute was rejected.
- A new issue, only when the groups above are empty.

The claim is `claim/green-<n>`. When the claim fails, take the next item.

A plan without tests has no branch yet: create `issue-<n>` from `origin/main`. An adopted PR keeps its own branch. A rename repair has no implementation step: do not claim it.
