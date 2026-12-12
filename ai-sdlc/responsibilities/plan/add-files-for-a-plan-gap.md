# Add files for a plan gap

<when>

- The newest marker on the issue is "lint plan gap".

</when>

<do>

- Add each named file to the plan as a conversion file, with its 5W1H block.
- Post the <fact>tracker.markers:plan-files-added</fact> marker.
- When the conversion takes the PR over <fact>limits:pr-size</fact>: file it as its own issue that merges first. Add it as a dependency.

</do>

<do-not>

- Do not start a plan review round.

</do-not>

<then>

- Next state: red, when an added file is frozen or the gap came from the tests.
- Otherwise: green.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`

</knowledge>
