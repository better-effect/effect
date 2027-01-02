# Reviews

- Every artifact (plan, RED tests, GREEN code) gets a review. Who may review it is in `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`. If your brief would have you review an artifact that this rule does not permit, stop and tell the sweep.
- A review covers every modified file as a whole against G8 and the rows listed in the issue, not only the changed lines (boy scout rule).
- Only a critical finding blocks approval. Record every finding on the source as `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md` describes.
- Every finding carries a proposed fix in 5W1H form. A finding without a fix is not valid, and the author may send it back.
- A verdict is one comment that starts with `VERDICT: APPROVED` or `VERDICT: CHANGES_REQUESTED`, followed by the line `ROUND: <n>`. The code reviewer also sets the commit status `review/verdict`. Never a formal "Approve" or "Request changes" review of the tracker.
- For a verdict on a PR, put `Review source: #<issue>` on a separate line below the reviewer metadata. Use the issue of the work order. This keeps the review linked after the PR leaves the open list.
- Use a fresh independent reviewer session on every round. Inspect the entire current change before reading earlier findings. Then read every page of `inputs/review-findings-*.md` and the earlier verdicts. Verify every previous finding on this revision, including resolved items. Record regressions under the same ID. Reconcile gaps from the original comments before claiming verification.
- A later round can discover any missed defect. Keep the same severity rules in every round. Preserve older class tags when referring to earlier findings.

<setup>

- `ai-sdlc/repository/config/models.md`

</setup>
