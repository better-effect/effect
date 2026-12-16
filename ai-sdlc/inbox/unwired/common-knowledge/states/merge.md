# Merge

The code reviewer adds the PR to the merge queue. The queue runs the full check.

- Moves to Closed: the queue merged the PR.
- Moves back to Implementation: the queue ejected the PR because of the PR, or the PR stopped being merge-ready.
- Stays in Merge: the queue ejected the PR for a reason outside it (the queue's own failure, or a PR ahead of it). The code reviewer queues it again once.
- Moves back to Code review: a commit landed after the approval.
- A PR only a person may merge: it waits on a person, who queues it.
