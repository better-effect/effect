# Reviews and verdicts

- A verdict is one comment (on the issue for plans, on the PR for RED and code). Add the effect `comment` with the verdict for a RED or code verdict, on the PR, not on the issue and not as a formal review. Older verdicts on some PRs are formal reviews (`APPROVED`, `COMMENTED`) or issue comments. Read them as verdicts by their first line, and count their rounds as the file of the round number says. Do not copy their place.

  ```
  VERDICT: APPROVED | CHANGES_REQUESTED
  ROUND: <n>
  stage=<plan-review|red-review|code-review> round=<n> reviewer=<worker id> model=<model id> sha=<head sha or "-">
  ```

  followed by the findings. Each finding: `path:line`, the G8 row or acceptance criterion it breaks, and a 5W1H fix. Before round 3, each critical finding starts with `[fix]` or `[decision]`. From round 3, it starts with `[decision]` or with one of the five class tags that `ai-sdlc/common-knowledge/review/reviews.md` lists, for example `[fix:bug]`. The runner refuses a request for changes from round 3 in which no finding has such a tag. A non-critical finding is one line marked `[follow-up #<n>]` in any round.

- The runner adds the fields `author-model=` and `independence=` to the third line. Leave both out. The runner refuses a value of a field that it cannot check.
- `independence=` is the independence level of the review (`ai-sdlc/common-knowledge/claiming/what-you-may-work.md`). The runner writes the level that the facts of your work order give. A `granted` verdict also names the link of the grant in its text. Read the field back as it stands: `cross-vendor`, `same-vendor` and `granted` are three levels.
- A verdict without an `independence=` field is an older verdict. Its level is unknown. Unknown is no exception and no precedent: do not read it as `same-vendor` or `granted`, and do not cite it to permit a review.
- A RED verdict writes the commit of the tests: the `sha=` of the newest RED READY marker, as the step "write the test verdict" says, also when a merge of main came after it. A code verdict writes the head sha that it reviewed.
- A plan verdict writes `sha=-`. A plan has no head sha: the `Base:` line of the plan names main. An older PLAN READY marker can hold a `sha=` field; do not copy it into the verdict.
- `author-model=` is the model of the hand-off marker that the verdict reviews (PLAN READY, RED READY or GREEN READY). When that marker is a merge or another round with no work commit of its own, and the newest work commit has another author model, the field keeps the model of the marker: name the other model in the text. The vendor check of `ai-sdlc/common-knowledge/claiming/what-you-may-work.md` holds for both models.
