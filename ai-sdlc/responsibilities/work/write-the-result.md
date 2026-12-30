# Write the result

<when>

- Your work on the item ended, or you cannot go on.
- Or a step needs a read that no input file holds, or a scratch worktree.

</when>

<do>

- Choose the outcome: `completed`, `handed-off`, `blocked`, `paused`, `failed` or `needs-input`, as the knowledge file of the work order says. Name the release reason of the outcome.
- A follow-up of a failed gate has two exits. In red and green, edit the files and send `change` again. In the other states, change the tree, commit, and write the result again. A finding on an old line of a file that your change touches is yours: a touched file passes every rule, so fix it in the same change. When that fix needs a file or a change that the plan does not hold, report a plan gap as `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md` says, with no effect `push`. Or, when the failure is only in files that your change does not touch (it fails on `origin/main` too), end with the outcome `blocked`, a `cause` that starts with `gate not mine: <gate>:`, and record the blocked case that fits: for a failure on `origin/main` the steps of `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md`, otherwise a question to a person as `ai-sdlc/responsibilities/any-stage/ask-a-question.md` says. The blocked exit has no effect `push`, no ready marker and no swap. A result with no new commit or no new change gets the same failure back at once, with no gate run.
- For each step of your files that posts a comment, changes a label, changes a body, opens or changes a PR, files an issue, adds a dependency, queues a PR or pushes: write its text into a file of the run folder, and add one effect to the list. Keep the order of the steps.
- Use only the kinds of effect in the list of allowed effects of the work order. A body file that names an issue or a comment of an earlier effect of the same list uses a placeholder, as the knowledge file says.
- A follow-up names a refused effect: write the effects before it first again, unchanged and in the same order. Then write the repaired effect and the effects after it.
- Keep the text of each marker as the work order gives it. The first line of a body file is the first line of its marker. The field `marker` of the effect holds the key of the marker, from the list in the work order, and never that line.
- For a workflow order in red or green, edit the files of your worktree with your file tools. Run no command and make no commit. Then return a `change` object that holds `base` (the head that the work order names) and `message` (one commit subject). Send no `patch`. The director stages every changed file of the worktree, commits it and runs the gates.
- When that change ends your work, write the hand-off into the same result: `handed-off` with `handoff`, the `change`, and all effects of the hand-off with the `push`. The director does the effects only when each gate passes. Do not write in a body that a gate passed: the gates did not run yet. When a body must quote a report that you did not read, send the `change` alone, with `needs-input` and empty `effects`. Then hand off after the follow-up. After a gate failure, no effect is done: edit the files again and send the result again with a new `change` and the new head as `base`. Include `verification` describing evidence for each handoff.
- At the red step, when the tests fail on purpose, set the field of the expected red failures, and name the failing cases in the body of your ready marker.
- For `needs-input`: name each read in the list of requests, and add no effect. The one exception is the pick of a decision, as the knowledge file says.
- List each process file that you read, in reading order. A file that you read in part, or only searched with a pattern, counts too.
- Name each place where you guessed, where you searched for a file that no file named, and where you stopped: the file that you were in and what was missing.
- Write the result file as the work order says: each body file first, then the result file in one write, as the last file. Then end the turn.

</do>

<do-not>

- Do not add an effect that no step of your files asks for.
- Do not leave out a guess or a search.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/team-tools/work-order.md`
- `ai-sdlc/common-knowledge/gates/before-every-push.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/states/transition-table.md`
- `ai-sdlc/common-knowledge/tracing/trace-note.md`
- `ai-sdlc/common-knowledge/context.md`

</knowledge>
