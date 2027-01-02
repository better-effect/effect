# Check the quorum of a decision

<when>

- A sweep runs, or an item of the questions job names this file.
- A decision issue is in the state "decide", and it does not wait on a person.

</when>

<do>

- Read the list of slots once in the pass. Find the roster and the model of each slot.
- For each such decision issue: read the asker and the counted picks, and find the eligible slots.
- The asker is unknown: the quorum is unreachable now.
- Two picks stand with no result, and no run holds the decision: the quorum is unreachable now.
- The roster is unknown: post nothing on the issue. Name the issue in the sweep note.
- The slots are short: post one quorum marker that says short. This is the row `quorum-short`.
- The slots are not short, and the newest quorum marker says short: post one quorum marker that says reachable. This is the row `quorum-reachable`.
- Compare the marker of this pass with the short marker before it. When nothing changed between the two, the quorum is unreachable.

</do>

<do-not>

- Do not post a disagreement marker.
- Do not count a busy slot as missing.
- Do not copy the option or the reason of a pick into a marker or a note.

</do-not>

<then>

- The quorum is unreachable: `ai-sdlc/responsibilities/decide/escalate-an-unreachable-quorum.md`.
- Otherwise: go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/decision-quorum.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
