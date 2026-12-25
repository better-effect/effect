# Hand off an implementation

<when>

- The change is pushed, or it goes in the same result as this hand-off. Or an adopted PR already does what the plan says.
- All spec cases pass. No stub or old shape is left. The runner runs its gates on the head that you hand off, for the effect `push`, and does the hand-off only when they pass. When you made no commit in this round, for example because the head is a merge of main that the tracker made, or the findings needed no commit, add the effect `push` anyway: the runner runs the gates on that head, and the marker names it.
- No frozen path differs from the frozen commit. The PR is within <fact>limits:pr-size</fact>. Every critical finding has an answer. A non-critical finding marked `[follow-up #<n>]` in the verdict needs none: its follow-up issue holds it (`ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`).

</when>

<do>

- Read the PR in the input files. When it is a draft, add the effect `mark-pr-ready` first. A draft cannot enter the merge queue, and the pick tool does not move a draft first.
- Add the effect `comment` with the marker <fact>tracker.markers:implementation-ready</fact>, after the effect `push` of the same list.
- The outcome is `handed-off` with the release reason `handoff` (`ai-sdlc/common-knowledge/team-tools/work-order.md`).
- Add the effect `swap-state-label` from `green` to `code-review`, with the row `green-handoff`.

</do>

<then>

- Next state: code review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/team-tools/work-order.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
