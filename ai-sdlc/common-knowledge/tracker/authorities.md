# Authorities

- Each mutable fact of an item has exactly one authority: the one place that holds the fact. Each authority has exactly one kind of writer.
- Every other place that shows the fact is a copy. A copy helps you find or check the fact. It never holds the fact.
- When the authority does not hold the fact, the fact is missing. A copy that holds it does not fill the gap.
- A list of authorities that names two authorities or two writers for one fact is wrong. Do not choose one of them. Report the list as a process defect, and work by this file until a person fixes it.
- When the authority and a copy disagree, the authority wins. Repair the copy from the authority. The stage label is the one exception: see the stage line below.

The authority of each fact:

- Stage: the stage record in the history of the item, `ai-sdlc/common-knowledge/tracker/stage-record.md`. The writer is the agent that posts the hand-off marker or the verdict. The stage label is a copy: a pick and a route read it, and the same agent moves it in the same step. Only the heal pass proposes a repair of the label from the record.
- Stage label of a PR: the stage label of its issue. The writer is the runner. It copies the label after each swap and after it opens the PR. Its rebuild repairs a PR whose label differs. The issue wins. A route never reads the stage label of a PR: it reads the issue.
- Ownership: the claim ref, together with the newest claim or released marker, as `ai-sdlc/common-knowledge/team-tools/work-order.md` says. The writer is the runner, in the name of the agent that works the item. The assignee of the issue is a copy.
- Plan: the plan sections of the issue body, as the newest <fact>tracker.markers:plan-ready</fact> marker hands them off. The writer is the planner.
- Code and tests: the commits of the work branch. The head sha is the `headRefOid` that <action>tracker:read-pr</action> prints in a single-job session, and the `headSha` of `inputs/pr.json` in a worker run. The writer is the author of the state. The `head=` field of a claim marker is a copy. The `sha=` field of a ready marker records which commit the author handed off: it is no copy of the current head.
- Approval: the verdict comment of the reviewer, with its `stage=` and `sha=` fields. It approves only the commit in its `sha=` field, or, for a plan, the plan of the newest <fact>tracker.markers:plan-ready</fact> marker before it. The writer is the reviewer. The verdict status on the commit is a copy.
- Frozen tests: the `sha=` field of the newest <fact>tracker.markers:tests-ready</fact> marker that an approving test verdict reviewed. The verdict must name the same commit in its `sha=` field. The writer is the test reviewer. The <fact>tracker.markers:tests-frozen-a-line-in-the-pr-body</fact> line is a copy. The test review writes it in the same step.
- Decision: the decision record of `ai-sdlc/repository/knowledge/sources.md`. For one item, it is the <fact>tracker.markers:answer</fact> marker or the <fact>tracker.markers:approved-by-a-person</fact> marker. The writer is a person. A note of an agent that repeats the decision is a copy.
- Dependency: the dependency in the tracker, <action>tracker:list-dependencies</action> in a single-job session and `inputs/dependencies.json` in a worker run. The writer is the agent that files or plans the item. A "Depends on" line in the issue body is a copy.
- Waiting on a person: the label <fact>tracker.labels:waiting-on-a-person</fact>. The writer is an agent: the agent that asks the question adds it, and the agent that settles the question removes it.
- Execution: the check runs of the tracker on the head sha: <action>tracker:read-pr</action> in a single-job session, `inputs/pr-checks.json` in a worker run. The writer is CI. A marker that reports a check is a copy.
- History: the comments and the reviews of the issue and its PR, each with its `created_at` time. The writer is the agent or the person who posts it. An edit changes only `updated_at`, and it does not make a comment newer.
- A runner that runs, and the state of its slots: the start comment of the runner on the sweep log, <fact>tracker.markers:contribute-start</fact>, with its `beat=` field and its slot lines. The writer is the runner. Its beat edits the comment. An end line with the same start id ends the runner. The local log of the runner is a copy.

Two samples:

- A list names the stage label and the stage record both as the authority of the stage. The list is wrong: the stage has one authority, the stage record.
- A PR body says that the tests are approved at a commit, and no approving test verdict names that commit. The tests are not approved. The PR body is a copy, and it cannot take the place of the verdict.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
