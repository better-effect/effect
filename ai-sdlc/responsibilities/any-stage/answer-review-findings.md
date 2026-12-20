# Answer review findings

<when>

- A verdict on your work has findings.

</when>

<do>

- Read the issue's comments and the PR's review threads; a finding may be attached to either one.
- Fix each finding. Reply on its thread with the commit sha. Resolve the thread. A finding in the verdict comment itself has no thread, for example a `CHANGES_REQUESTED` verdict posted as a PR comment and not as a review. Answer all its findings in one comment on the same PR or issue: link the verdict, and name the commit sha of each fix.
- Or answer the finding once with a 5W1H counter-proposal. Post it where the finding is: a reply on its PR review thread, or an issue comment that links the verdict when the finding is in the verdict comment. Leave the thread open for the next reviewer. The hand-off follows also with no new commit: its marker names the unchanged head.
- A non-critical finding that the verdict marks `[follow-up #<n>]` needs no change and no answer in this round: its follow-up issue holds it. You may name it in your answer as left to that issue. A finding marked `[fix]`, or with no mark, needs a fix or a counter-proposal, also when it names an issue.
- A "failed check" marker with no verdict after it: the failed check is the one finding. There is no review thread to answer. List the failed checks with <action>tracker:list-pr-checks</action>, read the log of each with <action>tracker:read-failed-log</action>, fix the cause, and add the effect `push`: the runner runs the gates before it pushes.
- Before you add the effect `push`, fetch the PR branch and compare its head with your base. Another run can push the same fix while you work, for example a merge of main that clears a failed check. When the remote head already holds your fix, make no new commit: add the effect `push` anyway, so that the runner runs the gates on the remote head, and hand off with its sha.
- A failed check whose cause a commit on main fixed: merge `origin/main` into the branch. That merge is the fix. Add the effect `push` for the merge commit.
- When the remote branch holds a commit that you did not make, and its new commits only merge main: merge `origin/issue-<n>` into your branch, run your checks again and add the effect `push`. When your tree after that merge is the same as the remote head, make no new commit and add the effect `push` anyway. When a commit that is not a merge of main is there, stop: the runner pushes nothing.
- A failed check that passes in the gates of the runner: follow `ai-sdlc/common-knowledge/gates/a-check-fails-only-in-ci.md`.

</do>

<do-not>

- Do not leave a finding without an answer.

</do-not>

<then>

- Next: the hand-off of your state. Your route names it. Under `responsibilities/` it is `plan/hand-off-a-plan.md`, `red/hand-off-failing-tests.md` or `green/hand-off-an-implementation.md`.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/gates/a-check-fails-only-in-ci.md`

</knowledge>
