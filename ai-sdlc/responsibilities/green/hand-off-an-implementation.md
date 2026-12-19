# Hand off an implementation

<when>

- The change is pushed. Or an adopted PR already does what the plan says.
- All spec cases pass. No stub is left. The gates of the runner passed on the head that you hand off. The runner runs them for the effect `push`. When you made no commit in this round, for example because the head is a merge of main that the tracker made, or the findings needed no commit, add the effect `push` anyway: the runner runs the gates on that head, and the marker names it.
- No frozen path differs from the frozen commit. The PR is within <fact>limits:pr-size</fact>. Every critical finding has an answer. A non-critical finding marked `[follow-up #<n>]` in the verdict needs none: its follow-up issue holds it (`ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`).

</when>

<do>

- Read the PR in the input files. When it is a draft, add the effect `mark-pr-ready` first. A draft cannot enter the merge queue, and the pick tool does not move a draft first.
- The runner checks your claim before the marker goes out. When your claim ended, the runner ends the run as `ownership-lost` and adds no ready marker: a second ready marker for the same head duplicates the hand-off of the run that holds the claim (`ai-sdlc/common-knowledge/team-tools/work-order.md`).
- Add the effect `comment` with the marker <fact>tracker.markers:implementation-ready</fact>, after the effect `push` of the same list.
- The outcome is `handed-off` with the release reason `handoff` (`ai-sdlc/common-knowledge/team-tools/work-order.md`). The runner releases the claim before the label swap and removes the worktree: a reviewer can claim a few seconds after the swap, and a released marker after its claim reads as the end of its claim.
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
