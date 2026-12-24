# Fix a merge conflict

<when>

- The newest marker on the issue is "conflict".

</when>

<do>

- When you are a red or green worker of the runner, do not merge. Clear the conflict as `inputs/main-conflicts.md` says, and send the files as `change`. The lines below say which text each file gets.
- Merge the main branch into your work branch. When an earlier run of yours left a merge in progress in your worktree, continue that merge: compare each file with both sides before you accept it.
- Resolve the conflict as `merge-main.md` says. A conflict in a generated file, for example a doc page: take the side of main, then run its generator. Do not edit the output by hand.
- Commit the merge with explicit paths, then add the effect `push`. The runner runs the gates of the state before the push.
- An approved code review before the conflict does not carry over: the merge brings new code. Hand off to code review as for each other push, with the round that `ai-sdlc/common-knowledge/review/round-number.md` gives.

</do>

<do-not>

- Do not rebase.
- Do not force push.
- Do not change a frozen path to resolve the conflict. Do not resolve a conflict in a frozen path by hand either.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.
- A conflict inside a frozen path: abort the merge, then `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.
- The merge has no conflict, but a frozen test fails after it because main changed what the test reads, for example a fixture or a rule: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`. Do not edit the frozen file.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/merge-main.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
