# Fix a merge conflict

<when>

- The newest marker on the issue is "conflict".

</when>

<do>

- The director merges the main branch into your work branch before your run. You run no version control command: you do not merge, you do not commit and you do not abort. When the merge has conflicts, the director leaves it in progress in your worktree. The input `merge-in-progress.md` of your order lists each conflicted file. A follow-up of the gate `main-merge` can list conflicted files too.
- Open each listed file. A conflict is between the lines `<<<<<<<` and `>>>>>>>`. The part above `=======` is the side of your branch. The part below it is the side of main. Compare both sides before you accept one.
- Resolve the conflict with your file tools, as `merge-main.md` says. Edit the file so that it holds the right content, and remove every marker line. A conflict in a generated file, for example a doc page: take the side of main, then ask the director to run its generator. Do not edit the output by hand.
- A file that one side deleted holds no marker. Keep the file, or name it in `remove` of `change`.
- Send `change` with `base` and `message`, then add the effect `push`. The director checks that no marker line is left, stages the files and concludes the merge commit. A file that still holds a marker gets a follow-up, and the director pushes nothing. The runner runs the gates of the state before the push.
- Say in the result which files you resolved, and which side or which mix each file now holds.
- An approved code review before the conflict does not carry over: the merge brings new code. Hand off to code review as for each other push, with the round that `ai-sdlc/common-knowledge/review/round-number.md` gives.

</do>

<do-not>

- Do not try to run a version control command. The director never rebases and never force pushes.
- Do not leave a marker line in a file that you resolved.
- Do not change a frozen path to resolve the conflict. Do not resolve a conflict in a frozen path by hand either.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.
- A conflict inside a frozen path: leave the markers in that file and send no `change`, then `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`. The director concludes no merge that holds a marker.
- The merge has no conflict, but a frozen test fails after it because main changed what the test reads, for example a fixture or a rule: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`. Do not edit the frozen file.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/merge-main.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
