# Reviews and verdicts

- A verdict is one comment (on the issue for plans, on the PR for RED and code). Post a RED or code verdict as a comment on the conversation of the PR, not on the issue and not as a formal review. Older verdicts on some PRs are formal reviews (`APPROVED`, `COMMENTED`) or issue comments. Read them as verdicts by their first line, and count their rounds as the file of the round number says. Do not copy their place: a run posted a code verdict on the issue #685 because an earlier one stood there, and another run guessed how a `COMMENTED` review counts on #839 (14 Dec).

  ```
  VERDICT: APPROVED | CHANGES_REQUESTED
  ROUND: <n>
  stage=<plan-review|red-review|code-review> round=<n> reviewer=<worker id> model=<model id> author-model=<model id> independence=<cross-vendor|same-vendor|granted> sha=<head sha or "-">
  ```

  followed by the findings. Each finding: `path:line`, the G8 row or acceptance criterion it breaks, and a 5W1H fix. From round 3, each critical finding starts with `[fix]` or `[decision]`. A non-critical finding is one line marked `[follow-up #<n>]` in any round.

- `independence=` is the independence level of the review (`ai-sdlc/common-knowledge/claiming/what-you-may-work.md`). Write the level that the check before the verdict gave. A `granted` verdict also names the link of the grant in its text. Read the field back as it stands: `cross-vendor`, `same-vendor` and `granted` are three levels.
- A verdict without an `independence=` field is an older verdict. Its level is unknown. Unknown is no exception and no precedent: do not read it as `same-vendor` or `granted`, and do not cite it to permit a review.
- A RED verdict writes the commit of the tests: the `sha=` of the newest RED READY marker, as the step "write the test verdict" says, also when a merge of main came after it. A code verdict writes the head sha that it reviewed. A run on #664 had to guess between the two (14 Dec).
- A plan verdict writes `sha=-`. A plan has no head sha: the `Base:` line of the plan names main. An older PLAN READY marker can hold a `sha=` field; do not copy it into the verdict (#1824, 14 Dec).
- `author-model=` is the model of the hand-off marker that the verdict reviews (PLAN READY, RED READY or GREEN READY). When that marker is a merge or another round with no work commit of its own, and the newest work commit has another author model, keep the model of the marker in the field and name the other model in the text. The vendor check of `ai-sdlc/common-knowledge/claiming/what-you-may-work.md` holds for both models. Two red reviews of #318 had to guess this, and one stopped (14 Dec).
