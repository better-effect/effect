# Stop an inconsistent item

<when>

- You hold the claim on an item.
- An input of its state is missing, the issue holds two or more stage labels, or the tests-frozen line disagrees with the frozen commit.

</when>

<do>

- Do no work of the state.
- Read each input file of the work order again, just before you act. When an input is stale, ask for a fresh one: the outcome `needs-input`, with a request of the kind `issue` or `pr` and its number.
- Find the hand-off of the stopped item that fits, and do it. Its rows are `stop-frozen-line-missing` and `stop-frozen-commit-missing`.
- Change only the copies that the hand-off names. Leave every other label as it is.
- The outcome and the release reason are the ones that the hand-off names.

</do>

<do-not>

- Do not choose a stage. Do not move the stage label to the stage record: only the heal pass proposes that repair.
- Do not write the tests-frozen line. Only the test review writes it.
- Do not continue the item after the release, also when the repair comes soon.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/inputs-before-execution.md`
- `ai-sdlc/common-knowledge/tracker/authorities.md`
- `ai-sdlc/common-knowledge/tracker/stage-record.md`
- `ai-sdlc/common-knowledge/tracker/precedence-on-conflict.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
