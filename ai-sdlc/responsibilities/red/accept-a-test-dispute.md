# Accept a test dispute

<when>

- The newest marker on the issue is "dispute".
- You read the dispute, and the test is wrong.

</when>

<do>

- Check that the plan lists each file that the repair changes for RED. A frozen path (a `test/` folder, a `.spec.ts` file, a fixture or a snapshot) is in scope also when the plan does not list it, or lists it under GREEN. Source: `FROZEN_PATTERNS` in `tools/scripts/frozen-diff.ts`. Do not judge a refusal from the plan: the runner runs the red scope check with the approved plan on the head when it gets the effect `push`.
- When the runner sends a follow-up for the gate `red-scope` that lists a file of the repair, drop the effect `push` for it: report a plan gap as `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md` says, and skip the rest of this list.
- Commit a new test commit that repairs the test and add the effect `push` for it. Do not merge main into the branch for the repair: a branch behind main is no blocker (`ai-sdlc/responsibilities/red/hand-off-failing-tests.md`). Merge main first only when the dispute or the plan asks for it, or the draft PR shows a conflict with main. Every merge of main, also the merge for a throwaway GREEN below, resolves its conflicts as `ai-sdlc/common-knowledge/commands/merge-main.md` says: a generated file takes the side of main and its generator runs again.
- A dispute can ask for a new baseline (fixture digests, counts) that only the GREEN code produces. Measure it on a throwaway GREEN: write the GREEN diff of the plan as a patch and send it in a `run-tests` request with the field `patch` and the specs of the dispute. The director merges nothing into your branch: it applies the patch in a scratch worktree of the `base` that you name (`issue-branch-merged-with-main` for the newest main), prints the value in the report, and discards the scratch worktree. When a GREEN hunk conflicts with main, keep the GREEN side. Commit only the new baseline. Name in the marker that the numbers come from a throwaway GREEN on the merged main.
- When the branch already holds the GREEN commits, there is no throwaway: ask the director for a run of the spec with a `run-tests` request and the `base` `issue-branch-merged-with-main`, and read the numbers in the report. Name in the marker that the numbers come from the branch with its GREEN commits on the merged main. Do not apply a diff from the `RED-SHA` to the head in this case: when merges of main are between them, the diff also carries the changes of main, for example deleted changesets.
- The GREEN commits on the branch can be unfinished, so that the merged tree cannot give the disputed value yet, for example a rule that GREEN has not registered. Then write the missing GREEN edits of the plan by hand on top of the merged scratch tree, measure, and discard them, as the next step says. Do not wait for a clean GREEN head, and do not end the run as `blocked` for a decision about it.
- When the branch holds no GREEN commit, there is no GREEN diff to apply: write the GREEN edits of the plan by hand in the uncommitted tree, measure, and discard them in the same way. Do not take a whole file from one side of a merge to get the GREEN change: a frozen file then loses the RED additions, and only the spec counts show it. Use the action, or a three-way merge of each file.
- The branch can already hold a commit by the GREEN run that changes a frozen path, for example a regenerated fixture. No rule keeps you from accepting the dispute. Check that commit as a repair of your own: ask the director to run the spec that the dispute names (a `run-tests` request), and read the report. The runner runs the red scope check on the head at the push. When the spec passes and the values are right, keep the commit and name it in the dispute accepted marker. Otherwise push a new test commit that sets the right values.
- A dispute that cites a lint rule: read the source of the rule before the repair. A `local/<id>` rule is `tools/lint-local/<id>.ts`, and its row is in `tools/config/lint/borrowed.ts`. Another rule of the catalogue is in `packages/lint/src/rules/`.
- An expected message that holds a random part, for example a temp path with a UUID, cannot be a plain string. Assert the whole message with a regular expression that starts with `^`, ends with `$`, has no `m` flag and no `|` outside a group, and matches only the random part with a pattern. `local/exact-message-assertion` takes this form as a whole match. Take the fixed text of the message from the throw site on the branch head.
- Add the effect `comment` with the marker <fact>tracker.markers:dispute-accepted</fact> and the effect `comment` with the marker <fact>tracker.markers:tests-ready</fact>, both after the effect `push`.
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
