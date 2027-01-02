# Answer review findings

<when>

- A verdict on your work has findings.

</when>

<do>

- Read the issue's comments and the PR's review threads; a finding may be attached to either one.
- Fix critical findings. Collect minor repairs for the single pass. Address unresolved review threads on their own merits. For a finding on a review thread, add the effect `reply-thread` with the commit sha of the fix, then the effect `resolve-thread`. A finding in the verdict comment itself has no thread, for example a `CHANGES_REQUESTED` verdict posted as a PR comment and not as a review. Answer the critical findings and the findings selected for this pass in one `comment` effect with the marker `none`: link the verdict, and name the commit sha of each fix. The runner posts that comment on the issue, also when the verdict is on the PR.
- Or answer the finding once with a 5W1H counter-proposal. Post it where the finding is: the effect `reply-thread` on its PR review thread, or a `comment` effect with the marker `none` that links the verdict when the finding is in the verdict comment. Add no `resolve-thread` effect: leave the thread open for the next reviewer. The hand-off follows also with no new commit: its marker names the unchanged head.
- When the fix needs a file that the plan does not list, report a plan gap: `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`. When it needs a frozen path in green, dispute the test: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.
- Keep older `[follow-up #<n>]` links. Carry new finding IDs into the handoff comment with one PROPOSE line per answer. Collect minor repairs for the single pass described in `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`. After the pass, later minor notes are advice.
- A "failed check" marker with no verdict after it: the failed check is the one finding. There is no review thread to answer. Read the failed checks in `inputs/pr-checks.json` and their logs in `inputs/failed-logs/`, fix the cause, and add the effect `push`: the runner runs the gates before it pushes.
- When the remote head already holds your fix, make no new commit: add the effect `push` anyway, so that the runner runs the gates on the remote head, and hand off with its sha.
- A "queue ejected" or "merge check failed" marker: `inputs/queue-state.json` names the reason, and `inputs/failed-logs/` holds the logs of the merge group when the runner could read them. The runner merges main before your order. Clear a conflict as `inputs/main-conflicts.md` says. With no log, ask the director to run the tests of the files that the marker or the reason names (a `run-tests` request), fix the cause, and add the effect `push`: the runner runs the gates on the merged head.
- A failed check whose cause a commit on main fixed: the runner merged main before your order, and that merge is the fix. Add the effect `push` for it. Do not merge main yourself.
- When the remote branch holds a commit that you did not make, and its new commits only merge main: make no merge, and add the effect `push`. The runner merges the remote branch before a run, and its gate names what is left. When a commit that is not a merge of main is there, another author pushed: push nothing, and ask a person as `ai-sdlc/responsibilities/any-stage/ask-a-question.md` says, with no effect `push`.
- A failed check that passes in the gates of the runner: follow `ai-sdlc/common-knowledge/gates/a-check-fails-only-in-ci.md`.

</do>

<do-not>

- Do not leave a critical finding or an unresolved review thread without an answer.

</do-not>

<then>

- Another author pushed a commit that is not a merge of main: `ai-sdlc/responsibilities/any-stage/ask-a-question.md`.
- Next: the hand-off of your state. Your route names it. Under `responsibilities/` it is `plan/hand-off-a-plan.md`, `red/hand-off-failing-tests.md` or `green/hand-off-an-implementation.md`.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/gates/a-check-fails-only-in-ci.md`

</knowledge>
