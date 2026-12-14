# Reviews and verdicts

- A verdict is one comment (on the issue for plans, on the PR for RED and code):

  ```
  VERDICT: APPROVED | CHANGES_REQUESTED
  ROUND: <n>
  stage=<plan-review|red-review|code-review> round=<n> reviewer=<worker id> model=<model id> author-model=<model id> sha=<head sha or "-">
  ```

  followed by the findings. Each finding: `path:line`, the G8 row or acceptance criterion it breaks, and a 5W1H fix. From round 3, each critical finding starts with `[fix]` or `[decision]`. A non-critical finding is one line marked `[follow-up #<n>]` in any round.

- A plan verdict writes `sha=-`. A plan has no head sha: the `Base:` line of the plan names main. An older PLAN READY marker can hold a `sha=` field; do not copy it into the verdict (#1824, 14 Dec).
- `author-model=` is the model of the hand-off marker that the verdict reviews (PLAN READY, RED READY or GREEN READY). When that marker is a merge or another round with no work commit of its own, and the newest work commit has another author model, keep the model of the marker in the field and name the other model in the text. The vendor check of `ai-sdlc/common-knowledge/claiming/what-you-may-work.md` holds for both models. Two red reviews of #318 had to guess this, and one stopped (14 Dec).
