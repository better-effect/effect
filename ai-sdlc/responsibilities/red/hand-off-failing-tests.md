# Hand off failing tests

<when>

- The spec compiles and fails for the right reason.
- Every acceptance criterion has a case.
- The commits hold only the test files and the stubs of the plan. The draft PR is open.

</when>

<contract>

- changes:
  - merge: main into the work branch, for a pinned value that main changed.
  - commit: a new test commit after that merge.
  - push: the work branch, only when the remote head lacks your last commit.
  - marker: <fact>tracker.markers:tests-ready</fact>.
  - comment: an answer, a note or a list of expected failures.
  - label: the stage label, to red review.
- outputs: marker <fact>tracker.markers:tests-ready</fact>, with the round and the `sha=` of the remote head. Red review reads that sha as the commit of the tests.
- on-failure: a failed push: the runner sends a follow-up. Add no effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker while the push is refused.
- retry: read-back: the branch log before a merge or a commit, the comments and the labels of the issue before a post or a swap.
- done-when: the result holds the effect `push` of your last commit, and the effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker that holds that sha. A local commit alone does not finish the hand-off.
- judgment: none. The round is a count: `ai-sdlc/common-knowledge/review/round-number.md`.

</contract>

<do>

- Add the effect `push`, when an earlier step of this run did not add it: a result holds one effect `push` only. The runner pushes, and the remote branch then holds your last commit. When the push fails on conflicts in files that only GREEN changes: add no marker. Which commit is the RED head, and whether the GREEN commits stay, is a decision. Add the effect `file-issue` for it, and the effect `add-dependency` with its `id` as the blocker, as the case "Blocked by a question that no open issue tracks" of `ai-sdlc/common-knowledge/team-tools/work-order.md` says. The outcome is `blocked` with the release reason `blocked` and a `cause`.
- Do not merge main for the hand-off. A branch behind main is no blocker. A merge of main that the plan asks for, or that a draft PR in conflict with main needs before the tests, belongs to `write-failing-tests`, before the first test. It is not a merge for the hand-off. Merge main only after a "conflict" marker, when the red route sends you to fix the conflict. When a merge that you started conflicts in files that only GREEN changes, abort it and push only your test commits.
- Two more cases need a merge of main. A red review finding that asks for a merge of main: merge in `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`, and then hand off. A commit on main after your base that changes a value your tests pin, for example a rule count or a frozen pin file: merge main before the hand-off, measure the pinned values again, and fix the tests in a new test commit.
- The <fact>tracker.markers:tests-ready</fact> marker starts its comment: its first line is the marker. Post an answer, a note or a list of expected failures after the marker lines or in a comment of its own, never above the marker. A route by the newest marker does not see an answer above the marker.
- Add the effect `comment` with the marker <fact>tracker.markers:tests-ready</fact>, after the effect `push`, also when the branch holds GREEN commits, for example after an accepted dispute or a red review round. The "tests carried" marker (`RED CARRIED`) is for GREEN only, when GREEN pushes the test commits. The `sha` of the tests ready marker is the remote head that the effect `push` pushed, also when that head is a merge commit of main. On a system-change issue, add `no-verify=<gate>`. Its round is the count of the earlier tests ready markers on the item, plus one. A red review round or a new plan round between them does not change this count. Count the markers on all pages of the issue.
- The outcome is `handed-off` with the release reason `handoff` (`ai-sdlc/common-knowledge/team-tools/work-order.md`).
- Add the effect `swap-state-label` from `red` to `red-review`, with the row `red-handoff`. It is the last effect of the list. Set `expectedRedFailures` to true in the result when a case fails on a stub at the head, and name the failing cases in the body of the ready marker.

</do>

<do-not>

- Do not write or change the `RED-SHA` line of the PR body. Only the test review writes it.
- Do not write the implementation of an issue for which you wrote the tests.

</do-not>

<then>

- Next state: red review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/team-tools/work-order.md`
- `ai-sdlc/common-knowledge/commands/branches.md`

</knowledge>
