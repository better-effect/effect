# Release a claim

<when>

- Your run reached an outcome that releases: `completed`, `handed-off`, `blocked` or `failed` (`ai-sdlc/common-knowledge/claiming/runs-and-slots.md`). The outcomes `paused`, `ownership-lost` and `idle` release nothing.
- Your step closed the issue, or the item needs no more work. The reason is `done`.
- You handed the item to the next stage with its ready marker (`PLAN READY`, `RED READY`, `GREEN READY`) or a verdict. The reason is `handoff`.
- The next step of the item waits on an answer of a person or on a merge, and you posted no ready marker or verdict. The reason is `waiting`.
- You posted a `DISPUTE` marker and moved the item back to red. The reason is `handoff`: the RED author has the next step.
- You posted a `MERGE WITHDRAWN` marker and moved the item back to code review or to green. The reason is `handoff`: that stage has the next step.
- A check on the PR still runs, and the route sent you back to your task, for example `routes/in-code-review.md` under `ai-sdlc/`. The reason is `waiting`. You posted no marker, and the pick lists the item again when the checks end. Do not keep the claim to wait for the checks.
- After the claim, you found that you may not work the item (`ai-sdlc/common-knowledge/claiming/what-you-may-work.md`), and you posted no marker. The reason is `stopped`: the next step is free for another worker.
- A cause outside the item stops its next step: an open issue, or a tool that does not run. The reason is `blocked`.
- You moved the item back to plan after a plan gap, also a plan gap that another worker posted. The reason is `handoff`: the planner has the next step. Move the stage label to plan before the release. A release with `waiting` and no label move left an issue in red with a plan gap as its newest marker.

</when>

<do>

- When a released marker with your run id is on the item already (the hand-off releases before the label swap, or an earlier finish of this run), skip the delete and the marker.
- Before the delete, run <action>telemetry:self-check</action> in your worktree, as the finish in `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says. The reasons `done` and `handoff` need `clean`: commit and push first.
- Before the delete, read the claim markers, and take the case of the release in `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`. Delete the claim only when the newest claim marker is your claim. When it is the claim of another run, delete no ref and post nothing. When the claim ref is gone already and the claim is yours, skip the delete and post the released marker.
- Post the <fact>tracker.markers:released</fact> marker with its reason, as a new comment. Do not edit your claim comment: only a beat edits it.
- Edit the issue body before the released marker. After the marker, another worker can claim the item at once: do not edit the issue body any more. The writes of the lines below, the label swap of a hand-off and the trace note are the only writes after it.
- Blocked by another issue: add that issue as a dependency of the item with <action>tracker:add-dependency</action>, so that the item leaves the pick.
- Blocked by an open owner question (`Q<n>`) that another issue tracks, and that issue waits on a person: add the <fact>tracker.labels:waiting-on-a-person</fact> label to the item, and name the question and its issue in the released marker. Do not add that issue as a dependency: its close does not answer the question.
- Blocked by an open owner question (`Q<n>`) that was asked on the item itself, and that no other issue tracks: the reason is `blocked`. Add the <fact>tracker.labels:waiting-on-a-person</fact> label to the item, and name the question and the item in the released marker. Add no dependency and file no decision: the item tracks its own question.
- Blocked by an event outside the repository, for example a release of an outside package: file the event issue, or reuse the open one for the same event, as `ai-sdlc/common-knowledge/tracker/outside-events.md` says. Add it as a dependency of the item with <action>tracker:add-dependency</action>. The reason is `blocked`. Ask no question and add no <fact>tracker.labels:waiting-on-a-person</fact> label to the item.
- Blocked by a question that no open issue tracks, for example which base a branch needs: first file the decision as the route `routes/when-you-need-a-decision.md` under `ai-sdlc/` says. Then add the decision issue as a dependency of the item. A `blocked` release with no dependency leaves the item in the pick, and the next worker hits the same cause.
- Blocked by a call that only a person makes and that no open issue tracks, for example the date of a release or a stable version of an outside tool: post the owner question (`ai-sdlc/common-knowledge/questions/question-format.md`) on the item, add the <fact>tracker.labels:waiting-on-a-person</fact> label, and name the question in the released marker. The pick then skips the item. Do not file a model decision: a model cannot settle it.
- Remove your worktree as the outcome says, with the checks of the finish in `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`: only your own marked worktree, no foreign process in it, and never a dirty one.

</do>

<do-not>

- Do not delete the work branch.
- Do not release a claim only because your run ends while the next step is yours. The outcome is `paused`: keep the claim. The next run of your slot continues the item.
- Do not keep a claim to wait for someone else. A beat with no work on the item is no work.
- When the newest marker is another worker's live claim, delete only your own claim ref and post no released marker; see `ai-sdlc/common-knowledge/claiming/claiming-work.md`.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`
- `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`
- `ai-sdlc/common-knowledge/tracker/outside-events.md`

</knowledge>
