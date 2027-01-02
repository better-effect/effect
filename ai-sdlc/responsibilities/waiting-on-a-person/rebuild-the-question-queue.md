# Rebuild the question queue

<when>

- A sweep runs.

</when>

<do>

- The questions job does this step with code. When the runner has that job, do nothing here.
- List the open issues that wait on a person, in the pick order.
- Write one line for each issue in the question queue: the link, the reason in one sentence, and the work that it blocks.
- Write no line twice.
- When no state has pickable work and intake finds nothing: add the <fact>tracker.markers:team-idle</fact> marker once.

</do>

<do-not>

- Do not treat the queue as the source. The issues are the source.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`
- `ai-sdlc/common-knowledge/commands/tracker-queries.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
