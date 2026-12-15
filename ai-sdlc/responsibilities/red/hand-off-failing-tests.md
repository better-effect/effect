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
- on-failure: a failed push, or a remote head that is not your last commit: post no <fact>tracker.markers:tests-ready</fact> marker.
- retry: read-back: the branch log before a merge or a commit, the remote head before a push, the comments and the labels of the issue before a post or a swap.
- done-when: <action>vcs:read-remote-head</action> prints your last local commit, and the newest <fact>tracker.markers:tests-ready</fact> marker on the issue holds that sha. A local commit alone does not finish the hand-off.
- judgment: none. The round is a count: `ai-sdlc/common-knowledge/review/round-number.md`.

</contract>

<do>

- Check with <action>vcs:read-remote-head</action> that the remote branch holds your last commit. When it does not, push again. When the push fails on conflicts in files that only GREEN changes, post no marker; release the claim with the reason `blocked`. GREEN carries the commits ("carry a test repair").
- Do not merge main for the hand-off. A branch behind main is no blocker. A merge of main that the plan asks for, or that a draft PR in conflict with main needs before the tests, belongs to `write-failing-tests`, before the first test. It is not a merge for the hand-off. Merge main only after a "conflict" marker, when the red route sends you to fix the conflict. When a merge that you started conflicts in files that only GREEN changes, abort it and push only your test commits.
- Two more cases need a merge of main. A red review finding that asks for a merge of main: merge in `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`, and then hand off. A commit on main after your base that changes a value your tests pin, for example a rule count or a frozen pin file: merge main before the hand-off, measure the pinned values again, and fix the tests in a new test commit. Main moved pinned counts (#3170) during the RED runs of #882 and #1824, one run started a merge and aborted it, and the other merged only after a finding (13 Dec).
- The <fact>tracker.markers:tests-ready</fact> marker starts its comment: its first line is the marker. Post an answer, a note or a list of expected failures after the marker lines or in a comment of its own, never above the marker. A run put an answer above `RED READY`, and a route by the newest marker does not see it (#352, 13 Dec).
- Post the <fact>tracker.markers:tests-ready</fact> marker, also when the branch holds GREEN commits, for example after an accepted dispute or a red review round. The "tests carried" marker (`RED CARRIED`) is for GREEN only, when GREEN pushes the test commits. The `sha` of the tests ready marker is the remote head that <action>vcs:read-remote-head</action> printed, also when that head is a merge commit of main. On a system-change issue, add `no-verify=<gate>`. Its round is the count of the earlier tests ready markers on the item, plus one. A red review round or a new plan round between them does not change this count. Count the markers on all pages of the issue. After six earlier markers on #882, a run posted `round=1` (13 Dec).
- Release the claim before the label swap, with the reason `handoff`. Keep the work branch. A reviewer can claim a few seconds after the swap. A released marker after its claim reads as the end of its claim.
- Move the issue to red review (<fact>tracker.labels:swap</fact>).

</do>

<do-not>

- Do not write or change the `RED-SHA` line of the PR body. Only the test review writes it. Until then the frozen check fails on the old `RED-SHA`: that failure is expected, and it is not yours to fix.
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
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/commands/branches.md`

</knowledge>
