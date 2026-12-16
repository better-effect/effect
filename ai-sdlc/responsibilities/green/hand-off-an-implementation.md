# Hand off an implementation

<when>

- The change is pushed. Or an adopted PR already does what the plan says.
- All spec cases pass. No stub is left. The preflight passes on the head that you hand off. When you pushed nothing in this round, for example because the head is a merge of main that the tracker made, or the findings needed no commit, run the full preflight on that head before the marker. A few gates that you chose are not the preflight. When the preflight fails in a spec that your change does not touch, run the same spec on `origin/main` in a scratch worktree before you release. When it fails there too, do `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md`. When it passes there, your branch breaks it: fix it.
- No frozen path differs from the frozen commit. The PR is within <fact>limits:pr-size</fact>. Every critical finding has an answer. A non-critical finding marked `[follow-up #<n>]` in the verdict needs none: its follow-up issue holds it (`ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`).

</when>

<do>

- Read the PR. When it is a draft, mark it ready with <action>tracker:mark-pr-ready</action> first. A draft cannot enter the merge queue, and the pick tool does not move a draft first.
- Immediately before the marker, read the newest claim or released marker with <action>tracker:read-newest-claim-marker</action>. When it is not the claim with your run id, your claim ended: the outcome is `ownership-lost`. Post no ready marker, release nothing, and finish as `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says. A second ready marker for the same head duplicates the hand-off of the run that holds the claim.
- Post the <fact>tracker.markers:implementation-ready</fact> marker.
- Release the claim before the label swap, with the reason `handoff`. Remove the worktree. A reviewer can claim a few seconds after the swap. A released marker after its claim reads as the end of its claim.
- Move the issue to code review (<fact>tracker.labels:swap</fact>).

</do>

<then>

- Next state: code review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
