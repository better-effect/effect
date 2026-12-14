# Accept a test dispute

<when>

- The newest marker on the issue is "dispute".
- You read the dispute, and the test is wrong.

</when>

<do>

- Check that the plan lists each file that the repair changes for RED. A frozen path (a `test/` folder, a `.spec.ts` file, a fixture or a snapshot) is in scope also when the plan does not list it, or lists it under GREEN. Source: `FROZEN_PATTERNS` in `tools/scripts/frozen-diff.ts`. Do not judge a refusal from the plan: commit the repair in your worktree and run <action>build:red-scope-check-with-plan</action> on it before the push.
- When the check lists a file of the repair, do not push it: report a plan gap as `ai-sdlc/responsibilities/green/report-a-plan-gap.md` says, and skip the rest of this list.
- Push a new test commit that repairs the test. Do not merge main into the branch for the repair: a branch behind main is no blocker (`ai-sdlc/responsibilities/red/hand-off-failing-tests.md`). Merge main first only when the dispute or the plan asks for it, or the draft PR shows a conflict with main. A RED run on #677 merged main for the repair, resolved generated files by hand, and had to guess (13 Dec). Every merge of main, also the merge for a throwaway GREEN below, resolves its conflicts as `ai-sdlc/common-knowledge/commands/merge-main.md` says: a generated file takes the side of main and its generator runs again. A RED run on #358 read the red-scope tool to learn this (14 Dec).
- A dispute can ask for a new baseline (fixture digests, counts) that only the GREEN code produces. Measure it on a throwaway GREEN: merge main into your RED branch, apply the GREEN diff to the uncommitted tree with <action>vcs:apply-throwaway-green</action>, measure, then discard the change with <action>vcs:discard-uncommitted</action>. When a GREEN hunk conflicts with main, keep the GREEN side. Commit only the new baseline. Name in the marker that the numbers come from a throwaway GREEN on the merged main.
- When the branch already holds the GREEN commits, there is no throwaway: merge main into a scratch copy of the branch as the step above says, and measure on that tree. Name in the marker that the numbers come from the branch with its GREEN commits on the merged main (#685, 13 Dec). Do not apply a diff from the `RED-SHA` to the head in this case: when merges of main are between them, the diff also carries the changes of main, for example deleted changesets.
- The GREEN commits on the branch can be unfinished, so that the merged tree cannot give the disputed value yet, for example a rule that GREEN has not registered. Then write the missing GREEN edits of the plan by hand on top of the merged scratch tree, measure, and discard them, as the next step says. Do not wait for a clean GREEN head, and do not release the claim for a decision about it. Three RED runs on #882 stopped or guessed here (14 Dec).
- When the branch holds no GREEN commit, there is no GREEN diff to apply: write the GREEN edits of the plan by hand in the uncommitted tree, measure, and discard them in the same way (#833, 13 Dec). Do not take a whole file from one side of a merge to get the GREEN change: a frozen file then loses the RED additions, and only the spec counts show it (#352, 13 Dec). Use the action, or a three-way merge of each file.
- The branch can already hold a commit by the GREEN run that changes a frozen path, for example a regenerated fixture. No rule keeps you from accepting the dispute. Check that commit as a repair of your own: run <action>build:red-scope-check-with-plan</action> and the spec that the dispute names. When both pass and the values are right, keep the commit and name it in the dispute accepted marker. Otherwise push a new test commit that sets the right values. A RED run on #677 read a rule "the repair is by a worker other than the dispute author" that no file holds, and stopped (13 Dec).
- A dispute that cites a lint rule: read the source of the rule before the repair. A `local/<id>` rule is `tools/lint-local/<id>.ts`, and its row is in `packages/lint/src/catalogue/borrowed.ts`. Another rule of the catalogue is in `packages/lint/src/rules/`. A RED run on #3165 found no file that named these places (14 Dec).
- An expected message that holds a random part, for example a temp path with a UUID, cannot be a plain string. Assert the whole message with a regular expression that starts with `^`, ends with `$`, has no `m` flag and no `|` outside a group, and matches only the random part with a pattern. `local/exact-message-assertion` takes this form as a whole match. Take the fixed text of the message from the throw site on the branch head (#3165, 14 Dec).
- Post the <fact>tracker.markers:dispute-accepted</fact> marker and the <fact>tracker.markers:tests-ready</fact> marker.
- Move the issue to red review (<fact>tracker.labels:swap</fact>).
- Do not write or change the `RED-SHA` line of the PR body. Only the test review writes it. Until then the frozen check fails on the old `RED-SHA`: that failure is expected, and it is not yours to fix.

</do>

<then>

- Next state: red review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
