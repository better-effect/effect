# Add files for a plan gap

## When

- The newest marker on the issue is "lint plan gap".

## Do

- Add each named file to the plan as a conversion file, with its 5W1H block.
- Post the "plan files added" marker.
- When the conversion takes the PR over the size limit: file it as its own issue that merges first. Add it as a dependency.

## Do not

- Do not start a plan review round.

## Then

- Next state: red, when an added file is frozen or the gap came from the tests.
- Otherwise: green.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
