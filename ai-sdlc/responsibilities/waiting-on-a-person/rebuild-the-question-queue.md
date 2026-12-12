# Rebuild the question queue

## When

- A sweep runs.

## Do

- List the open issues that wait on a person, in the pick order.
- Write one line for each issue in the question queue: the link, the reason in one sentence, and the work that it blocks.
- Write no line twice.
- When no state has pickable work and intake finds nothing: add the "team idle" marker once.

## Do not

- Do not treat the queue as the source. The issues are the source.

## Then

- Next state: the same.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`
- `ai-sdlc/common-knowledge/commands/tracker-queries.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
