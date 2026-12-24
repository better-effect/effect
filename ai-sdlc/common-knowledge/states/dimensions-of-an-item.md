# Dimensions of an item

## Six dimensions

- The state of an item is six facts. Each fact is one dimension. Each dimension has its own authority, as `ai-sdlc/common-knowledge/tracker/authorities.md` says.
- Stage: the step of the item. The values are backlog, plan, plan review, red, red review, green, code review and merge. A decision issue has decide or approval. The authority is the stage record, `ai-sdlc/common-knowledge/tracker/stage-record.md`. The stage label is its copy, and the label decides the pick and the route.
- Ownership: free, or held by one run. The authority is the claim ref with the newest `claim` or `released` marker. A live claim names its run in the `run=` field.
- Availability: available, waiting on a person, or blocked by an open dependency. A person wait is the label <fact>tracker.labels:waiting-on-a-person</fact>. An open dependency is an open issue that blocks the item in the tracker, <action>tracker:list-dependencies</action> in a single-job session, `inputs/dependencies.json` in a worker run, and that does not have the label <fact>tracker.labels:kind-decision</fact>.
- Execution: the check runs of the tracker on the head sha of the PR: none, running, failed or passed. A draft PR counts as not ready. In a worker run, read both in `inputs/pr.json` and `inputs/pr-checks.json`. In a single-job session, read both with <action>tracker:read-pr</action>.
- Artifact validity: each approval binds to the artifact that its verdict names. An approval is valid when its `sha=` field is the current head, or, for a plan, when no newer <fact>tracker.markers:plan-ready</fact> marker follows it. Otherwise it is void. The frozen commit is valid when the tests-frozen line names it.
- Decision: none, pending or decided. A decision is pending while an open issue with the label <fact>tracker.labels:kind-decision</fact> blocks the item in the tracker. It is decided when that issue is closed, or when it holds the state approval and the label of a decision by models.

## Each dimension changes alone

- A step changes only the dimensions that it names. A value of one dimension never sets the value of another.
- Only a stage marker moves the stage, as the stage record says. A `claim`, `released` or `trace` marker changes the ownership only. So the end of a run does not move the stage. A run moves the stage only when it posts a hand-off marker or a verdict and swaps the label in the same step.
- A claim, a release, a person wait, a new dependency, a decision, a check run and a new head do not move the stage.
- The stage record reads some facts of other dimensions, for example the head sha of a code verdict. It reads them only when a stage marker is there. The dimension itself stays separate.

Sample:

- Issue A is in green. A green run holds a live claim on it. A decision issue blocks it and is still open. So the stage is green, the ownership is that run, and the decision is pending. All three facts hold at the same time.
- The run ends with the outcome `blocked`, `paused` or `failed`. A `blocked` run leaves its record: the effect `add-dependency`, or a question with the effect `add-label`. It posts no stage marker. The stage stays green. The ownership changes: free after a release, or still held after a pause. The decision stays pending until a person settles it.
- Only a <fact>tracker.markers:implementation-ready</fact> marker with the swap to code review moves the stage.

## Pickability comes from the dimensions

- Pickability is no dimension. No label, marker or field holds it. Compute it each time from the six dimensions and the eligibility policy of the worker.
- An item is pickable for a worker in a state when each dimension has a value that does not block that state (the list below), the stage label is that state, and the eligibility policy lets the worker work it.
- A change of one dimension changes the pick only through this rule. The other dimensions keep their values.

Sample:

- Issue B is in red. No run holds a claim. It has no person wait, no open dependency and no pending decision. A red worker that the eligibility policy lets work it can pick it.
- An agent asks a person a question on B and adds the label <fact>tracker.labels:waiting-on-a-person</fact>. B is no longer pickable. Its stage stays red, and its stage label stays `stage:red`. When the agent that settles the question removes the label, B is pickable again in red.

## The values that block work

- The author states are plan, red and green. The review states are plan review, red review, code review and merge.
- Stage backlog: blocks every worker state. No worker picks a backlog issue.
- Ownership held by a live claim of another run: blocks every state of the issue for every other run. An issue has one lease in all states together: `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`.
- Availability waiting on a person: blocks every state.
- Availability blocked by an open dependency: blocks every state, the author states and the review states.
- Decision pending: blocks the review states. It does not block the author states. This is the decision exception: an author may work while a decision issue is open. One limit holds. When the newest `claim` or `released` marker is a `released` marker with the reason `blocked`, and a decision issue that blocks the item is still open, the author state is blocked too.
- Execution running, or a draft PR: blocks code review and merge. It blocks no author state.
- Execution failed: blocks nothing by itself. The <fact>tracker.markers:failed-check</fact> marker is a stage marker. It moves the item to green.
- Artifact validity void: blocks no pick. The check of inputs before execution stops the work, `ai-sdlc/common-knowledge/tracker/inputs-before-execution.md`.
- Decision none or decided, ownership free, availability available, execution passed or none, and a valid artifact block nothing.

Sample:

- Issue C is in green. An open decision issue blocks it. A green worker may pick C under the decision exception.
- Issue C moves to code review. The decision issue is still open. A code reviewer may not pick C.
- Issue D is in green. An open issue with no `kind:decision` label blocks it. No green worker and no reviewer may pick D.

## Exceptions are values, not stages

- The stages are the list in the first section. Do not add a stage, a stage label or a `wait:` label for an exception. Record the exception as a value of the dimension that it belongs to.
- A person wait is availability. An open dependency is availability. An open decision issue is a pending decision. Checks that still run, or a draft PR, are execution. A new head after an approval is artifact validity. A paused or stopped run is ownership.
- An issue that a person builds, an epic, a decision issue and a tracking issue stay out of the worker stages. Their body or their `kind:` label says so.

Which item is an anomaly:

- An open issue with no stage label and no stage marker in its history is in the backlog. A new issue is such an issue. It is no anomaly.
- An open issue with exactly one stage label and no stage marker is in the stage of its label. It is no anomaly.
- An open issue whose stage record gives a stage, and whose stage label is another stage or is missing, is an anomaly. For example, a <fact>tracker.markers:plan-ready</fact>, <fact>tracker.markers:tests-ready</fact> or <fact>tracker.markers:implementation-ready</fact> marker with no stage label, or with the label of the stage before the hand-off. A hand-off releases the claim before the swap of the label. So read the item again one minute after the marker before you note it.
- An open issue with two or more stage labels is an anomaly.
- A check run that has not finished is no anomaly. The item stays in its stage, and execution holds the wait.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
