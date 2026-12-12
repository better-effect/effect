# Pick groups by activity

- Take the first group that has an item. Inside a group, use the pick order.

Planning:

- Every pickable issue in plan is one group. An issue that plan review sent back does not jump the order.

Plan review and red review:

- Every pickable issue in that state is one group.

Red:

- Your own open PRs in red with something new: a verdict, a dispute, a test repair, a failed check or a conflict.
- Any other open PR in red that needs repair and has no live claim.
- An open PR in green that needs work and has no live claim, when you did not write its tests.
- An issue that you worked before, back in red without an open PR.
- A new issue.

Green:

- Your own PRs with something new since your last push: changes requested, a failed check, a conflict or an ejection from the queue.
- Any other open PR in green that needs repair and has no live claim, when you did not write its tests.
- A PR with approved tests that waits for its implementation, when you did not write its tests.
- Your issues that are free again.
- A new issue.
- A rename repair has no implementation step. Do not claim it.

Code review:

- The states code-review and merge are one group. Neither comes first.
- Then red review, when the session also works that state.
- Never review work whose author is on your vendor. From round 3, take only an issue that you did not review before.
