# Add files for a plan gap

<when>

- The newest marker on the issue is "lint plan gap".

</when>

<do>

- Add each named file to the plan as a conversion file, with its 5W1H block.
- Add the effect `comment` with the marker <fact>tracker.markers:plan-files-added</fact>.
- When the conversion takes the PR over <fact>limits:pr-size</fact>: add the effect `file-issue` for it as its own issue that merges first. Add the effect `add-dependency` with the `id` of that effect as the blocker.
- Add the effect `swap-state-label` from `plan` to `red` when an added file is frozen or the gap came from the tests, otherwise to `green`, with the row `lint-gap-files`. It is the last effect. The outcome is `handed-off` with the release reason `handoff`.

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
