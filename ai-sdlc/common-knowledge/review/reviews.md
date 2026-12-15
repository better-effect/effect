# Reviews

- Every artifact (plan, RED tests, GREEN code) gets a review. Who may review it is in `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`. If your brief would have you review an artifact that this rule does not permit, stop and tell the sweep.
- A review covers every modified file as a whole against G8 and the rows listed in the issue, not only the changed lines (boy scout rule).
- Only a critical finding blocks approval; non-critical findings go to one follow-up issue and the review approves.
- Every finding carries a proposed fix in 5W1H form. A finding without a fix is not valid, and the author may send it back.
- A verdict is one comment that starts with `VERDICT: APPROVED` or `VERDICT: CHANGES_REQUESTED`, followed by the line `ROUND: <n>`. The code reviewer also sets the commit status `review/verdict`. Never a formal "Approve" or "Request changes" review of the tracker.
- A re-review is always a fresh reviewer session that gets the PR link and the earlier findings. From round 3 it raises only unfixed earlier findings, problems the latest change introduced, and new correctness or security bugs; anything else becomes a follow-up issue (Q106). A gap of another kind is no finding of the verdict, but it is not dropped: file it in the follow-up issue, also when it is small or was not raised in an earlier round. A round-3 plan review of #2277 left missing 5W1H rows out of both (14 Dec).
- From round 3, each critical finding names its class in its tag: `[fix:unfixed]`, `[fix:latest-change]`, `[fix:bug]`, `[fix:security]` or `[fix:owner-decision]`. A finding without one of these classes, and a finding of form (the wording of a criterion, the shape of a section, a list that a later gate checks), is no critical finding: it goes to the follow-up issue, and it does not stop an approval. A planner or an author may answer a finding without a class with `out of round-3 scope` and nothing more. A round-3 review of #466 and a round-11 review of #2025 sent plans back for form alone (15 Dec).

<setup>

- `ai-sdlc/setup/models.md`

</setup>
