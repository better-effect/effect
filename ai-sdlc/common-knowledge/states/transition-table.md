# Transition table

## What the table is

- The table lists every permitted transition of an item. One row is one transition.
- A row moves the stage label, closes the issue, or posts a marker and keeps the label.
- Besides its rows, each state has the exits of `ai-sdlc/common-knowledge/states/in-any-state.md`.
- The routes follow the table. A route line that makes a transition does what its row says, and nothing more.
- The table has two parts. This file holds the rules, the decision rows and the rows from the backlog to red review. `ai-sdlc/common-knowledge/states/transition-table-green-to-merge.md` holds the rows of green, code review and merge, and the rows that start in more than one state.
- The stage record reads the event of each row, as `ai-sdlc/common-knowledge/tracker/stage-record.md` says. The label decides the pick and the route. When the record gives another stage than the target of a row, the label stays at the target of the row, and the heal pass notes the difference.

## The fields of a row

- The first line is the key of the row, the source and the target: ``- `<key>`: <source> to <target>.``
- From: the permitted source states. Each one is a stage label that the issue holds when the row starts.
- Entry: each route line that leads to the row, as the name of the route file without `.md` and the start of its condition in quotes. A row that no route reaches names the task step that does it, for example a step of the sweep.
- Inputs: the facts that the row reads, each from its authority.
- Guards: the conditions that must all hold. The row fires only when each one holds.
- Evidence: only in a repair row. The facts that prove that the missed transition happened.
- Event: the marker that the row posts as its success event. "None" when the row posts no marker.
- To: the stage label after the row, or "closed".
- After: the postconditions beyond the defaults of the section "Postconditions".
- Recovery: the recovery beyond the defaults of the section "Recovery".
- A row leaves out a field that has nothing beyond the default.

## Every route line maps to a row

- Until a tool checks the inventory, it is a manual check: the validation pass compares each route line with the rows by reading.
- An entry quotes the start of the condition of its route line verbatim, without code marks and without fact codes.

- Each line of each route maps to at least one row, or to one action of the list below that moves no stage.
- Each row names at least one entry: a route line or a task step.
- The inventory test lists each line of each route. It finds the line in the Entry field of a row, or in the list below. A line that it finds in neither place fails the test.
- The test also reads the Entry field of each row. An entry that names a route line that does not exist fails the test.
- Sample: the merge route loses its line "the queue ejected the PR". The rows `merge-retry` and `merge-return` still name it, through the ejection route. The test fails, and it names both rows.

The route lines that move no stage:

- Go back: the line ends with "go back to your task" and writes nothing. These are the lines of `by-state` "the issue waits on a person", "the issue has no state" and "Otherwise"; `in-plan` "the issue is closed"; `in-code-review` "a check on the PR still runs"; `after-a-verdict` "the verdict is approved"; `when-you-need-a-decision` "you need no decision".
- Dispatch: the line only names another route or the task of a stage. The rows of that route or task cover it. These are the lines of `by-state` for plan, plan review, red, green, code review and merge; `in-plan` "an ANSWER marker after a QUESTION" and "Otherwise"; `in-plan-review` "Otherwise"; `in-red` "dispute"; `in-green` "Otherwise"; `in-green-by-kind-of-plan` "the work branch already holds the whole change"; `in-code-review` "Otherwise"; `in-merge` "the queue ejected the PR".
- Availability: the line changes only the availability, the ownership or the decision of the item, as `ai-sdlc/common-knowledge/states/dimensions-of-an-item.md` says. These are the lines of `by-state` "the newest marker is a question marker with no ANSWER" and the two-labels case of "an input of the state is missing"; `in-plan` "an ANSWER marker that names an open issue"; `in-red` "a plan verdict that approves, no RED READY marker exists"; `in-merge` "the PR is merged, or it is in the merge queue"; `when-you-need-a-decision` "Otherwise".
- Settle: `when-you-need-a-decision` "a decision in the decision log". It posts the <fact>tracker.markers:settled</fact> marker and keeps the label. The route of the state acts on that marker in the next run.
- Process docs: each line of `process-docs-by-request`. A change of the process docs is no item of the stages.

## Source states

- Before the first swap or close of a row, read the stage label of the issue. It must be one of the From states of the row.
- When it is not, the row is rejected. Write nothing of the row. The failure class is `invalid-transition`, `ai-sdlc/common-knowledge/failures/failure-classes.md`.
- A repair row finishes a transition whose event is on the item and whose label move was missed. It has its own From state and its own Evidence field.
- A repair row fires only when its evidence holds on a fresh read. Without the evidence, the repair row is rejected, as any row with a wrong source.
- Sample: a test verdict approves the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker. The issue holds `stage:red-review`: the row `tests-approve` moves it to green. The issue holds `stage:plan`: no row lets this verdict start in plan. The transition is rejected, the label stays, and no tests-frozen line is written. The issue holds `stage:red`: this is the repair source of `tests-approve`. It fires only with its evidence: the tests-ready marker that the verdict names is the newest stage marker before the verdict.

## Inputs

- Each row names its inputs. Read each one from its authority, `ai-sdlc/common-knowledge/tracker/authorities.md`, just before the first write of the row.
- An input that is missing, or that disagrees with its authority, rejects the row. Do the hand-off of a stopped item, `ai-sdlc/common-knowledge/tracker/inputs-before-execution.md`.
- Every row also needs two inputs that it does not list: exactly one stage label, and verified ownership when the run holds a claim on the item.
- The frozen evidence is two facts. The frozen commit is the `sha=` field of the newest <fact>tracker.markers:tests-ready</fact> marker that an approving test verdict names in its own `sha=` field. The <fact>tracker.markers:tests-frozen-a-line-in-the-pr-body</fact> line names that commit.
- Each row that leaves green, code review or merge needs the frozen evidence when the history holds a <fact>tracker.markers:tests-ready</fact> marker. An item with no RED files needs none.
- Verification-only work has the smaller input set of the row `plan-verify`. It needs no plan, no PR, no tests-ready marker and no frozen evidence.
- Sample: a GREEN run is ready to hand off. No approving test verdict names the `sha=` of the newest tests-ready marker. The row `green-handoff` is rejected: no <fact>tracker.markers:implementation-ready</fact> marker, no swap. The run moves the item to red review, as the row `stop-frozen-commit-missing` says.

## Guards

- A guard is a condition on facts that the row reads. The row fires only when each guard holds.
- The rows of one source state are in the order of the lines of its route. The first row whose guards all hold wins.
- A guard that reads a fact through a read that failed is unknown. An unknown guard does not hold, as `ai-sdlc/common-knowledge/failures/failed-reads.md` says. A guard of the form "zero items" is unknown too when its read failed on any page.
- When a guard is unknown, its row does not fire, and the row whose guard is its opposite does not fire either. Follow the recovery of the class of the failed read.
- Sample: in merge, the head is no longer the approved commit, and the queue ejected the PR. The rows `merge-new-head` and `merge-return` both match. `merge-new-head` comes first and wins.
- Sample: in code review, the read of the unresolved threads fails on page 2. The thread guard is unknown. The row `code-approve` does not fire, and the row `code-open-threads` does not fire either. No swap to merge happens.

## Events

- Each row names its event: the marker that it posts on success. It posts the event once.
- The fields of the event come from the reads of the row. For example, the `sha=` field of <fact>tracker.markers:tests-ready</fact> is the head that the `push` effect of the runner read.
- The event names a marker by its key, as `ai-sdlc/common-knowledge/tracker/markers.md` does. A tool can write the key in camel case: `tests-ready` is TestsReady.
- A rejected row posts no event. It can post the comment of a stop hand-off, but that comment is the event of another row.
- A repair row posts no event. The event of the missed transition is on the item already.
- Sample: a RED result holds a `push` effect and a `comment` effect with the marker `tests-ready`. The runner pushes, reads the remote head `abc123` and posts one tests-ready marker with `sha=abc123`. A second attempt after a timeout reads the issue, finds that marker, and posts none. A RED run whose remote head lacks its last commit posts no tests-ready marker.

## Postconditions

- The runner checks the default postconditions of each row: the event, the stage label and the release.
- Each line of the After field of the row holds.
- A row is complete when each postcondition holds.
- A row is pending when its event is on the item and another postcondition does not hold. A pending row is no new state. The label still names the source.
- The route of the source label finds the event as the newest marker and takes the repair row. The repair row writes only the missing postconditions.
- Sample: a RED run posts tests-ready and releases, and its swap does not land. The row is pending. The next red run takes the repair row `red-handoff-swap-repair`. It swaps the label and posts no marker. A replay after that reads the marker, the label `stage:red-review` and the release. It reports the row complete and writes nothing.

## Recovery

- Each write of a row follows the recovery of its failure class, `ai-sdlc/common-knowledge/failures/failure-classes.md`.
- After a lost response, read the authority of the postcondition that the write sets, before a second attempt. When the read shows the write, the write is done: go on to the next write of the row. When it does not, verify your ownership and attempt again within the budget.
- When the read shows a fact that changes a guard of the row, for example a new head, do not attempt again. Start the route of the state again at its first line.
- The runner reads the queue state back after a lost response of the queue request. The recovery is in the row `merge-queue`.
- A missed move of each stage is repaired one way, and a second pass writes nothing: `ai-sdlc/common-knowledge/states/reconciliation-of-a-missed-move.md`.

## Known differences with the stage record

In these moves the route moves the label, but no stage marker records the move. The stage record then keeps the old stage. The heal pass notes no difference for a case only when its evidence matches: the newest marker that is no stage marker is the one named, and it is newer than the newest stage marker. A later change gives each move a stage marker.

- A lint plan gap, after the files are added: evidence <fact>tracker.markers:plan-files-added</fact>, and the label is red or green.
- The return of a plan that a spec contradicts: evidence <fact>tracker.markers:spec-changed</fact>, and the label is plan.
- A plan amendment of a decision: evidence <fact>tracker.markers:plan-amendment</fact>, and the label is plan review.
- A settled question that changes the approved plan, in red: evidence <fact>tracker.markers:settled</fact>, and the label is plan.
- The replan of the items of a rejected model decision: evidence a decision issue that the item depended on holds <fact>tracker.markers:rejected-by-a-person</fact>, and the label is plan.
- A disputed finding that becomes a question: no file moves the label yet. The heal pass notes it as a question for a person.

## Rows: backlog and decisions

- `take-into-plan`: backlog to plan.
  - From: no stage label, and no stage marker in the history.
  - Entry: the sweep step or the triage step that takes issues into planning, the runner step of the triage that takes the mechanical candidates, or the unblock pass of the runner that takes the root blockers of a stall.
  - Inputs: the dependencies of the issue, the person wait, the priority label, the kind of the issue.
  - Guards: no open dependency, no person wait. No epic, decision, tracking issue, release work or issue that a person builds.
  - Event: none. The label alone gives the stage of an item with no stage marker.
  - To: plan.
  - After: the issue holds a priority label.
- `adopt-a-pr`: backlog to plan.
  - From: no stage label.
  - Entry: the sweep step that gives an issue to a PR.
  - Guards: the open PR closes no issue, or its issue has no state. It is no returned sync PR and not the open process PR.
  - Event: <fact>tracker.markers:adopted-pr</fact>.
  - To: plan.
  - After: the PR body holds the closing line of the issue.
- `first-pick`: decide to decide.
  - From: decide.
  - Entry: `by-state` "the issue is in decide".
  - Guards: before the post, read the labels only, never the comments. The model of the run is a top model for decisions. Its worker id asked no part of the question and holds no pick on the issue. The runner checks both. The question is not on the list of what models never decide. After its own post, the run counts the counted picks as the decision quorum file says: fewer than two, or its own pick is void.
  - Event: <fact>tracker.markers:pick</fact>.
  - To: decide.
  - After: the issue holds the <fact>tracker.labels:picked-by</fact> label of the vendor.
- `agreed-pick`: decide to approval.
  - From: decide.
  - Entry: `by-state` "the issue is in decide".
  - Guards: after its own post, two counted picks of two worker ids name the same option, and its own pick is the newer of the two (the decision quorum file). A void pick does not count. The question is not on the list of what models never decide.
  - Event: <fact>tracker.markers:pick</fact>, then <fact>tracker.markers:decided-by-models</fact>.
  - To: approval.
  - After: each item that waits for it reads the decision as decided at once. The dependency stays until a person closes the decision issue. The decision issue stays open.
- `picks-differ`: decide to decide, waiting on a person.
  - From: decide.
  - Entry: `by-state` "the issue is in decide".
  - Guards: after its own post, two counted picks name two options, and its own pick is the newer. Or the question is on the list of what models never decide, also when two counted picks agree on it. A void pick or an unreachable quorum never gives this row.
  - Event: <fact>tracker.markers:models-disagree</fact>.
  - To: decide.
  - After: the issue holds <fact>tracker.labels:waiting-on-a-person</fact>. The items that wait for it keep their dependency.
- `quorum-short`: decide to decide.
  - From: decide.
  - Entry: the sweep step that checks the quorum of a decision.
  - Guards: the team has fewer eligible slots than the decision needs, as the decision quorum file says, and the roster is known.
  - Event: <fact>tracker.markers:quorum</fact>.
  - To: decide. The label stays.
  - After: the newest quorum marker is short.
- `quorum-reachable`: decide to decide.
  - From: decide.
  - Entry: the sweep step that checks the quorum of a decision.
  - Guards: the team has enough eligible slots, and the newest quorum marker is short.
  - Event: <fact>tracker.markers:quorum</fact>.
  - To: decide. The label stays.
  - After: the run of short passes starts again.
- `quorum-unreachable`: decide to decide, waiting on a person.
  - From: decide.
  - Entry: the step that escalates an unreachable quorum.
  - Guards: two short passes in a row found the same roster and the same missing count, or the asker is unknown, or two picks stand with no result, or the body holds no option that a pick can name.
  - Event: <fact>tracker.markers:question</fact>.
  - To: decide.
  - After: the issue holds <fact>tracker.labels:waiting-on-a-person</fact>. No disagreement marker is posted.
- `person-approves`: approval to closed.
  - From: approval.
  - Entry: the question desk step for a person who approved a model decision.
  - Inputs: the reply of the person.
  - Event: <fact>tracker.markers:approved-by-a-person</fact>, with the id of the new decision log entry.
  - To: closed.
  - After: the newest part of the decision log holds the entry.
- `person-rejects`: approval to closed.
  - From: approval.
  - Entry: the question desk step for a person who rejected a model decision.
  - Inputs: the reply of the person.
  - Event: <fact>tracker.markers:rejected-by-a-person</fact>.
  - To: closed, as rejected.
  - After: a new issue holds the change that the rejection needs. Each open item that used the decision takes the row `rejected-decision-replan`.
- `decision-answer`: decide, waiting on a person, to closed.
  - From: decide.
  - Entry: the question desk step that closes a decision issue.
  - Guards: the answer settles the decision issue, and its enforcing issue exists.
  - Event: <fact>tracker.markers:answer</fact>.
  - To: closed.
  - After: no <fact>tracker.labels:waiting-on-a-person</fact> label. Each dependent issue holds a link to the answer.

## Rows: plan

- `plan-handoff`: plan to plan review.
  - From: plan.
  - Entry: `in-plan` both "conflict" or "failed check" lines, both "plan gap" lines, both `SETTLED` lines, each `ANSWER` line apart from the one that names an open issue, both lines of a verdict that requests changes, and "red ready or green ready". `in-plan-by-kind-of-issue` "the plan concludes that the issue is not needed", "an open PR given to the issue" and "Otherwise".
  - Inputs: the plan sections of the issue body, with the `Base:` line. The newest marker that the round answers.
  - Guards: the plan-base check passes against a fresh fetch of main.
  - Event: <fact>tracker.markers:plan-ready</fact>. The same comment holds the `red-files` block when RED needs files beyond the default red scope.
  - To: plan review.
  - After: the release comes before the swap, with the reason `handoff`.
- `plan-verify`: plan or green to plan review, verification only.
  - From: plan, green.
  - Entry: `in-plan-by-kind-of-issue` "the issue only reruns a stated check" and "a merged PR already meets every criterion". `in-green-by-kind-of-plan` "the plan lists no RED file and no GREEN file".
  - Inputs: the acceptance criteria of the issue body, the stated check, the sha of `origin/main`, and for a delivered issue the merged PR. This is the whole input set.
  - Guards: the rerun of the check on `origin/main`, in a detached scratch worktree, has no findings. With findings, the row is `plan-handoff`.
  - Event: <fact>tracker.markers:verified</fact>, with the main sha, the file count and the command. A delivered issue adds `delivered-by=#<PR>`.
  - To: plan review.
  - After: no PR is open for the issue.
- `plan-handoff-swap-repair`: plan to plan review.
  - From: plan.
  - Entry: `in-plan` "plan ready".
  - Evidence: the newest stage marker is <fact>tracker.markers:plan-ready</fact>.
  - Event: none.
  - To: plan review.
- `lint-gap-files`: plan to red or green.
  - From: plan.
  - Entry: `in-plan` "lint plan gap".
  - Inputs: the files of the <fact>tracker.markers:lint-plan-gap</fact> marker.
  - Event: <fact>tracker.markers:plan-files-added</fact>.
  - To: red when an added file is frozen or the gap came from the tests. Green otherwise.
  - After: a conversion that takes the PR over <fact>limits:pr-size</fact> is its own issue, and it blocks this issue. No plan review round starts.

## Rows: plan review

- `verify-confirm`: plan review or plan to closed, as completed.
  - From: plan review, plan.
  - Entry: `in-plan-review` "verified".
  - Entry from plan: `in-plan` "the close did not land". No second verdict: the close names the approving one.
  - Inputs: the <fact>tracker.markers:verified</fact> marker.
  - Guards: the rerun of the stated check at the stated commit agrees. For a delivered issue, each criterion holds at that commit.
  - Event: a plan verdict that approves.
  - To: closed, as completed.
- `plan-verdict-swap-repair`: plan review or plan to red or green.
  - From: plan review, plan.
  - Entry: `in-plan-review` "the newest marker is an approved verdict". `in-plan` "an approved plan verdict".
  - Evidence: the newest stage marker is a plan verdict that approves, and it follows the newest <fact>tracker.markers:plan-ready</fact> marker.
  - Event: none. No second verdict.
  - To: green when the plan lists no RED files. Red otherwise.
- `not-needed-approve`: plan review or plan to closed, as not planned.
  - From: plan review, plan.
  - Entry: `in-plan-review-by-conclusion` "the plan concludes not needed".
  - Entry from plan: `in-plan` "the close did not land". No second verdict: the close names the approving one.
  - Guards: the plan states the reason and its proof (a decision, a merged PR, or the file and the text on main), and the reviewer agrees.
  - Event: a plan verdict that approves.
  - To: closed, as not planned.
  - After: the close links the verdict. No PR opens.
- `plan-approve-no-red`: plan review to green.
  - From: plan review.
  - Entry: `in-plan-review-by-conclusion` "Otherwise".
  - Inputs: the newest <fact>tracker.markers:plan-ready</fact> marker and the plan that it hands off.
  - Guards: no critical finding. The plan lists no RED files.
  - Event: a plan verdict that approves, with `stage=plan-review` and `sha=-`.
  - To: green.
  - After: the findings that are not critical are in at most one follow-up issue. The swap comes before the release.
- `plan-approve`: plan review to red.
  - From: plan review.
  - Entry: `in-plan-review-by-conclusion` "Otherwise".
  - Inputs: as `plan-approve-no-red`.
  - Guards: no critical finding. The plan lists RED files.
  - Event: as `plan-approve-no-red`.
  - To: red.
  - After: as `plan-approve-no-red`.
- `plan-changes`: plan review to plan.
  - From: plan review.
  - Entry: `in-plan-review` "verified", when the reviewer disagrees. `in-plan-review-by-conclusion` both lines, with a critical finding. `after-a-verdict` "the verdict has an unresolved decision finding" and "no critical finding is disputed or repeated". `after-a-verdict` "Otherwise", after the decision issues of the disputed findings.
  - Guards: at least one critical finding.
  - Event: <fact>tracker.markers:verdict-changes-requested</fact>, with the round.
  - To: plan.

## Rows: red

- `red-handoff`: red to red review.
  - From: red.
  - Entry: `in-red` "a verdict that requests changes", both lines of "a plan verdict that approves" that write or prove tests, the second `SETTLED` line, "conflict" and "Otherwise". `in-red-by-kind-of-plan` "a test repair", "a cleanup repair" and "Otherwise".
  - Inputs: the plan verdict that approves, the approved plan, and the remote head.
  - Guards: the tests compile and fail for the right reason. The local gate `red-proof` proves this on the specs that the commits change. The full preflight runs in CI at GREEN. Each criterion has a case. The commits hold only the backbone and the test files of the plan. The draft PR is open. The claim is still yours before the push. The remote head holds your last commit.
  - Event: <fact>tracker.markers:tests-ready</fact>. Its `sha=` is the head that the `push` effect of the runner read.
  - To: red review.
  - After: the release comes before the swap, with the reason `handoff`. The work branch stays. The tests-frozen line is unchanged.
  - Recovery: a push that fails on conflicts in files that only GREEN changes ends the row with no event. Release with the reason `blocked`, with the effect `add-label` of the label <fact>tracker.labels:waiting-on-a-person</fact> as its record.
- `red-handoff-swap-repair`: red to red review.
  - From: red.
  - Entry: `in-red` "tests ready".
  - Evidence: the newest stage marker is <fact>tracker.markers:tests-ready</fact>.
  - Event: none. No test changes.
  - To: red review.
- `red-no-red-files-repair`: red to green.
  - From: red.
  - Entry: `in-red-by-kind-of-plan` "the plan lists no RED files".
  - Evidence: the newest stage marker is a plan verdict that approves, and the plan lists no RED files.
  - Event: none. No test and no PR.
  - To: green.
- `red-to-plan`: red to plan.
  - From: red.
  - Entry: `in-red` "SETTLED and the step that it names changes the approved plan" and "plan gap". The plan gap of the RED steps that actualize the plan or accept a dispute. The plan gap file of red and green: `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.
  - Event: <fact>tracker.markers:plan-gap</fact> for a new gap. None on the `in-red` lines: their marker is on the item already.
  - To: plan.
  - After: the PR is a draft. The branch and the PR stay.
- `dispute-accept`: red to red review.
  - From: red.
  - Entry: `in-red-after-a-dispute` "the disputed test is wrong".
  - Inputs: the <fact>tracker.markers:dispute</fact> marker, the approved plan, and the remote head.
  - Guards: the disputed test is wrong. The red-scope check with the plan passes on the repair commit. When it lists a file of the repair, the row is `red-to-plan`.
  - Event: <fact>tracker.markers:dispute-accepted</fact>, with the sha of the repair commit, then <fact>tracker.markers:tests-ready</fact>, with the remote head.
  - To: red review.
  - After: the tests-frozen line is unchanged.
- `dispute-reject`: red to green.
  - From: red.
  - Entry: `in-red-after-a-dispute` "Otherwise".
  - Inputs: the <fact>tracker.markers:dispute</fact> marker.
  - Guards: the disputed test is right. The marker names the criterion that requires it.
  - Event: <fact>tracker.markers:dispute-rejected</fact>.
  - To: green.

## Rows: red review

- `frozen-line-restore`: red review to the stage before the frozen-line marker.
  - From: red review.
  - Entry: `by-state` "the issue is in red review", when the newest stage marker is <fact>tracker.markers:frozen-line-missing</fact>.
  - Inputs: the `sha=` and the verdict link of that marker, and the newest <fact>tracker.markers:tests-ready</fact> marker.
  - Guards: the linked verdict approves the same sha, and that sha is the `sha=` of the newest tests-ready marker. When one differs, the row does not fire: review the tests, as `tests-approve` and `tests-changes` say.
  - Event: none.
  - To: the stage of the newest stage marker before the frozen-line marker, for example code review or merge.
  - After: the tests-frozen line names that sha.
- `tests-approve`: red review to green.
  - From: red review. Repair source: red, when the RED hand-off missed its swap.
  - Entry: `by-state` "the issue is in red review". Each line of `in-red-review-by-kind-of-work`.
  - Inputs: the newest <fact>tracker.markers:tests-ready</fact> marker and its `sha=`.
  - Guards: no open dependency. The eligibility policy lets the reviewer review the tests, on a fresh read before the verdict. No critical finding.
  - Evidence, for the repair source only: the tests-ready marker that the verdict names is the newest stage marker before the verdict.
  - Event: <fact>tracker.markers:verdict-approved</fact> on the PR, with `stage=red-review` and the `sha=` of the newest tests-ready marker. A later merge of main is not that sha. When the review finds this verdict already there, the event is none: the row writes only the missing postconditions.
  - To: green.
  - After: the tests-frozen line names that sha. The findings that are not critical are in at most one follow-up issue.
- `tests-changes`: red review to red.
  - From: red review.
  - Entry: each line of `in-red-review-by-kind-of-work`, with a critical finding. `after-a-verdict` "the verdict has an unresolved decision finding" and "no critical finding is disputed or repeated". `after-a-verdict` "Otherwise", after the decision issues of the disputed findings.
  - Guards: at least one critical finding, and its fix is no plan gap.
  - Event: <fact>tracker.markers:verdict-changes-requested</fact> on the PR.
  - To: red.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
