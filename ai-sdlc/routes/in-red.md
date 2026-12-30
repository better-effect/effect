# Route: in red, by the newest marker

Route by the newest marker that is not a claim, released or trace marker: `ai-sdlc/common-knowledge/tracker/markers.md`.

Skip a "failed check" marker (`CI RED <check>`, from any author) that is newer than the newest "tests ready" marker (`RED READY`), and route by the marker before it.

A verdict on the PR, as a review or as a comment, that is newer than the newest "tests ready" marker is the newest marker: route to the verdict line. The times of the labels do not count.

The text of the approved plan wins over the tests on the branch. When the plan says that RED starts again, write the tests again from the plan. When it does not say so, the tests of the earlier RED READY carry: prove them against the plan, and change only the cases that the plan changed.

A plan verdict that approves and is newer than a "conflict" marker (`MERGE CONFLICT`) is the newest marker: route to the verdict line. Do no merge of main, also when the plan asks for one: the runner merges it. When the order holds `inputs/main-conflicts.md`, clear the conflict first.

A red review verdict that requests changes and is newer than the newest RED READY stays open when a plan verdict approves after it and the earlier tests carry. Route to the line of a verdict that requests changes, and answer its findings on the approved plan. Then prove the tests and hand off.

A `SETTLED` marker names the step that its answer asks for, for example "replace the logic with the typed stub". Actualize the plan, follow the RED files as usual, and do that step when you reach its file.

<switch>

- When it is "dispute": read `ai-sdlc/routes/in-red-after-a-dispute.md`.
- When it is a verdict that requests changes, as an issue comment or as a review on the PR: read `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`.
- When it is a plan verdict that approves, and the plan says that RED starts again or that no earlier `RED-SHA` carries: read `ai-sdlc/responsibilities/red/actualize-the-plan.md`.
- When it is a plan verdict that approves, no `RED READY` marker exists, and the branch holds commits of GREEN: write no tests. Which commit is the RED head, and whether the GREEN commits stay, is a decision. Add the effect `file-issue` for it, add the effect `add-dependency` with that issue as the blocker, and end with the outcome `blocked`. Read the case "Blocked by a question that no open issue tracks" of `ai-sdlc/common-knowledge/team-tools/work-order.md`.
- When it is a plan verdict that approves, and the branch holds the tests of an earlier RED READY: read `ai-sdlc/responsibilities/red/prove-the-tests-fail.md`.
- When it is `SETTLED` and the step that it names changes the approved plan: read `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.
- When it is `SETTLED`: read `ai-sdlc/responsibilities/red/actualize-the-plan.md`.
- When it is "conflict": read `ai-sdlc/responsibilities/red/fix-a-merge-conflict-in-red.md`.
- When it is "plan gap": the move back to plan was missed. Write no tests. Read `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.
- When it is "tests ready": the hand-off missed its label swap. Read `ai-sdlc/responsibilities/red/finish-a-missed-hand-off.md`.
- Otherwise: read `ai-sdlc/responsibilities/red/actualize-the-plan.md`.

</switch>
