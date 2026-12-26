# Accept a test dispute

<when>

- The newest marker on the issue is "dispute".
- You read the dispute, and the test is wrong.

</when>

<do>

- Check that the plan lists each file that the repair changes for RED. A frozen path (a `test/` folder, a `.spec.ts` file, a fixture or a snapshot) is in scope also when the plan does not list it, or lists it under GREEN. Source: `FROZEN_PATTERNS` in `tools/scripts/frozen-diff.ts`. Do not judge a refusal from the plan: the runner runs the red scope check with the approved plan on the head when it gets the effect `push`.
- When the runner sends a follow-up for the gate `red-scope` that lists a file of the repair, drop the effect `push` for it: report a plan gap as `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md` says, and skip the rest of this list.
- Send a `change` that repairs the test, and add the effect `push` for it. Do not merge main, also when the dispute asks for it: the runner merges it before your order, and you clear a conflict as `inputs/main-conflicts.md` says. `ai-sdlc/common-knowledge/commands/merge-main.md` says which text each file gets.
- A dispute can ask for a new baseline (fixture digests, counts) that only the GREEN code produces. Measure it with a `run-tests` request for the specs of the dispute: the `base` is `issue-branch-merged-with-main`, and the `patch` holds the GREEN edits of the plan that the branch lacks. The director applies the patch in a scratch worktree, prints the value in the report and discards the worktree. Commit only the new baseline. Name in the marker that the numbers come from a throwaway GREEN on the merged main.
- When the branch already holds all GREEN commits, send the same request with no `patch`. Name in the marker that the numbers come from the branch with its GREEN commits on the merged main.
- When the GREEN commits are unfinished, for example a rule that GREEN has not registered yet, the `patch` holds only the missing edits. Do not wait for a clean GREEN head, and do not end the run as `blocked` for a decision about it.
- The branch can already hold a commit by the GREEN run that changes a frozen path, for example a regenerated fixture. No rule keeps you from accepting the dispute. Check that commit as a repair of your own: ask the director to run the spec that the dispute names (a `run-tests` request), and read the report. The runner runs the red scope check on the head at the push. When the spec passes and the values are right, keep the commit and name it in the dispute accepted marker. Otherwise push a new test commit that sets the right values.
- A dispute that cites a lint rule: read the source of the rule before the repair. A `local/<id>` rule is `tools/lint-local/<id>.ts`, and its row is in `tools/config/lint/borrowed.ts`. Another rule of the catalogue is in `packages/lint/src/rules/`.
- An expected message that holds a random part, for example a temp path with a UUID, cannot be a plain string. Assert the whole message with a regular expression that starts with `^`, ends with `$`, has no `m` flag and no `|` outside a group, and matches only the random part with a pattern. `local/exact-message-assertion` takes this form as a whole match. Take the fixed text of the message from the throw site on the branch head.
- Add the effect `comment` with the marker <fact>tracker.markers:dispute-accepted</fact> and the effect `comment` with the marker <fact>tracker.markers:tests-ready</fact>, both after the effect `push`.
- Set `expectedRedFailures` to true when a case of a changed spec still fails at the head because GREEN is owed, and name those cases in the ready marker.
- When `inputs/pr.json` shows a PR that is no draft, add the effect `convert-pr-to-draft` before the swap.
- Red review does not check for stub failures after this repair. It checks the repair against the approved plan and this dispute.
- Add the effect `swap-state-label` from `red` to `red-review`, with the row `dispute-accept`. The outcome is `handed-off` with the release reason `handoff`.
- Do not write or change the `RED-SHA` line of the PR body. Only the test review writes it.

</do>

<then>

- Next state: red review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/red-scope-check.md`
- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
