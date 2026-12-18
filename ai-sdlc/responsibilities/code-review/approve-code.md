# Approve code

<when>

- The verdict is approved and its status is success.
- Every merge-ready check passes.

</when>

<do>

- Add the effect `swap-state-label` from `code-review` to `merge`, with the row `code-approve`.
- The runner keeps the claim through the swap. An approval is no hand-off: the rule "release before the swap" does not apply. Go on to the merge in the same run: its effects come after the swap in the same result. `ai-sdlc/responsibilities/merge/queue-a-merge.md` ends the run with the outcome `handed-off` and the release reason `waiting`. The runner releases after the swap.

</do>

<then>

- Next: `ai-sdlc/responsibilities/merge/queue-a-merge.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
