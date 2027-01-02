# Hand off failing tests

<when>

- The spec compiles and fails for the right reason.
- Every acceptance criterion has a case.
- The commits hold only the test files and the stubs of the plan. The draft PR is open.

</when>

<contract>

- changes:
  - commit: a new test commit, for a pinned value that main changed.
  - push: the work branch, only when the remote head lacks your last commit.
  - marker: <fact>tracker.markers:tests-ready</fact>.
  - comment: an answer, a note or a list of expected failures.
  - label: the stage label, to red review.
- outputs: marker <fact>tracker.markers:tests-ready</fact>, with the round and the `sha=` of the remote head. Red review reads that sha as the commit of the tests.
- on-failure: a failed push: the runner sends a follow-up. Add no effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker while the push is refused.
- retry: read-back: the branch log before a commit, the comments and the labels of the issue before a post or a swap.
- done-when: the result holds the effect `push` of your last commit, and the effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker that holds that sha. A local commit alone does not finish the hand-off.
- judgment: none. The round is a count: `ai-sdlc/common-knowledge/review/round-number.md`.

</contract>

<do>

- Add the effect `push`, when no earlier step of this run added it: a result holds one effect `push` only. When the push fails on conflicts in files that only GREEN changes, add no marker: which commit is the RED head is a decision. File it as the case "Blocked by a question that no open issue tracks" of `ai-sdlc/common-knowledge/team-tools/work-order.md` says, and end with the outcome `blocked`.
- Do not merge main: a branch behind main is no blocker. The gate `main-merge` sends a conflict in a test file or a fixture back: clear it as `inputs/main-conflicts.md` says. When main changed a value that your tests pin, measure it again on the merged tree and commit it.
- The <fact>tracker.markers:tests-ready</fact> marker is the first line of its comment. Put each PROPOSE line for a structured finding in that same RED READY comment, below its marker. Additional explanations, notes and lists may be separate comments.
- Add the effect `comment` with this marker after the effect `push`, also when the branch holds GREEN commits. The `sha` is the remote head after the push, also when that head is a merge commit of main: <action>vcs:read-remote-head</action>. The round is the count of the earlier tests ready markers on all pages of the issue, plus one.
- The outcome is `handed-off` with the release reason `handoff` (`ai-sdlc/common-knowledge/team-tools/work-order.md`).
- Add the effect `swap-state-label` from `red` to `red-review`, with the row `red-handoff`. It is the last effect of the list. Set `expectedRedFailures` to true when a case fails on purpose at the head.
- The body of the ready marker names the backbone commit, each failing case, and in one line for each new case the wrong implementation that fails it.
- When the PR is open and your change adds, removes or renames a case, add the effect `edit-pr-body` with the new list of failing cases. When `inputs/pr.json` shows a PR that is no draft, add the effect `convert-pr-to-draft`. Both come before the swap.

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
