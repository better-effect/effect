# Pick order in red

Take the first group that has an item. Inside a group, use the normal pick order.

- Your own open PRs in `stage:red` with something new: a verdict, a `DISPUTE`, a test repair, a failed check or a conflict.
- Any other open PR in `stage:red` that needs repair and has no live claim.
- An open PR in `stage:green` that needs work and has no live claim, when you did not write its tests. Do it under `claim/green-<n>`.
- An issue that you worked on before, back in `stage:red` without an open PR.
- A new issue, only when the groups above are empty.

The first claim on an issue is the branch itself: create `issue-<n>` through the claim command. When the branch exists, claim `claim/red-<n>`, but only when the first claim is not live any more. An adopted PR: claim `claim/red-<n>` and work on its branch.

Post the `CLAIM` comment right after the claim. A first claim that stops before `RED READY` ends with a `RELEASED` comment.
