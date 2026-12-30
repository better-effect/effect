# Fix a merge conflict

<when>

- The newest marker on the issue is "conflict".

</when>

<do>

- A green worker does not merge and does not commit. Clear the conflict with your file tools as `inputs/main-conflicts.md` says, and send the files as `change`. The runner makes the merge, then runs the gates.
- `ai-sdlc/common-knowledge/commands/merge-main.md` says which text each file gets. A generated file, for example a doc page, gets the text of main: the director runs its generator after the merge.
- Add the effect `push` to the result with the hand-off.
- An approved code review before the conflict does not carry over: the merge brings new code. Hand off to code review as for each other push, with the round that `ai-sdlc/common-knowledge/review/round-number.md` gives.

</do>

<do-not>

- Do not rebase.
- Do not force push.
- Do not change a frozen path to resolve the conflict. Do not resolve a conflict in a frozen path by hand either.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.
- A conflict inside a frozen path: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`, with no effect `push`.
- The merge has no conflict, but a frozen test fails after it because main changed what the test reads, for example a fixture or a rule: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`. Do not edit the frozen file.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/merge-main.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
