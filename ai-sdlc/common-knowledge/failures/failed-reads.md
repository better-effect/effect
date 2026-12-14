# Failed reads

## A failed read is no empty result

- A read has one of three results: a value, an empty result, or a failure.
- An empty result comes only from a read that succeeded: exit 0, the output form of the action, and every page read. An empty list from such a read is a fact. It can clear a blocker.
- A failed read gives no value and no empty result. Its result is "unknown".
- When a read of pages fails on any page, also the last one, the whole read failed. Drop the pages that it printed before the failure. Do not use them as a partial list.
- An unknown result never clears a blocker, never makes an item pickable, and never permits a claim, a push, a hand-off, a close or a release.
- A check whose read fails counts as a check that failed. Before a claim, the line is a rejected candidate: take the next line of the pick list. During a step, stop the step, and follow the recovery of the class of the read.

## Ownership before each write

- A run that holds a claim on an item needs its ownership before each further write on that item: a push, a marker, a beat, a label, a dependency, a release, a close, and the delete of a claim ref. The trace note is the one exception: it changes no ownership.
- A write needs no ownership when the run holds no claim on the item: the first claim marker, and each step of an observer (the sweep, the watch, the heal pass, the question desk).
- Before such a write, verify your ownership with two reads:
  1. The newest `claim` or `released` marker of the item: <action>tracker:read-newest-claim-marker</action>, or <action>tracker:read-issue</action> when its scope is open. On a decision issue before your pick, use no read that shows the comments: when the scope is open, your ownership is unknown.
  2. The claim ref of your state: <action>vcs:list-remote-claims</action>.
- Your ownership is verified when both reads succeed, the holder of the item is your claim with your run id, as the claim refs file says, and the claim ref exists.
- Your ownership is lost when a read succeeds and shows another owner: the newest marker is a claim of another run, or a `released` marker that names your run id and that you did not post. A stray `released` marker that names another run id shows no other owner: `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`. The outcome is `ownership-lost`, as the recovery of its class says.
- Your ownership is unknown when either read fails. A claim ref alone does not verify it: the ref names the state, not the run.
- While your ownership is unknown, suspend each write of the item. Push nothing, post no marker, beat no lease, move no label and delete no ref. Commit in your own worktree with the hooks when the commit passes them: a local commit is no write on the item.
- Retry the reads within the budget of their class. A later read that succeeds decides:
  - It shows your claim: your ownership is verified. Go on with the suspended write, as a new attempt.
  - It shows another owner: the outcome is `ownership-lost`, for good. The run never pushes its suspended work, also when a still later read shows no owner.
- The budget of the reads is used up and ownership is still unknown: the outcome is `failed` with no write on the item. Keep the worktree with its local commits. Post the trace note only when the tracker takes it. The lease ends, and a later run takes the claim over as an expired claim.

## Samples

- The dependency read of issue 42 succeeds and prints nothing. The list is empty. No open issue blocks 42.
- The dependency read of issue 42 prints page 1, then fails on page 2 with a 502. The read failed. The blocker list is unknown. Issue 42 is not pickable in this run, and the run takes the next line.
- Before a push, the claim ref of the run exists, and the read of the newest claim marker fails with a timeout. Ownership is unknown. No push occurs. The run waits for the breaker. Its next read succeeds and shows a claim of worker-7 that took the expired lease. The outcome is `ownership-lost`. The run never pushes its commits.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
