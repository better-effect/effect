# Reviews

- Every artifact (plan, RED tests, GREEN code) is reviewed by a model from a different vendor than its author. When no such reviewer is available, a reviewer on a fallback model of the setup file reviews. As the last resort, the same model reviews. The verdict names the reviewer model. If your brief would have you review your own vendor's work without this fallback, stop and tell the sweep.
- A review covers every modified file as a whole against G8 and the rows listed in the issue, not only the changed lines (boy scout rule).
- Only a critical finding blocks approval; non-critical findings go to one follow-up issue and the review approves.
- Every finding carries a proposed fix in 5W1H form. A finding without a fix is not valid, and the author may send it back.
- A verdict is one comment that starts with `VERDICT: APPROVED` or `VERDICT: CHANGES_REQUESTED`, followed by the line `ROUND: <n>`. The code reviewer also sets the commit status `review/verdict`. Never a formal "Approve" or "Request changes" review of the tracker.
- A re-review is always a fresh reviewer session that gets the PR link and the earlier findings. From round 3 it raises only unfixed earlier findings, problems the latest change introduced, and new correctness or security bugs; anything else becomes a follow-up issue (Q106). A gap of another kind is no finding of the verdict, but it is not dropped: file it in the follow-up issue, also when it is small or was not raised in an earlier round. A round-3 plan review of #2277 left missing 5W1H rows out of both (14 Dec).

<setup>

- `ai-sdlc/setup/models.md`

</setup>
