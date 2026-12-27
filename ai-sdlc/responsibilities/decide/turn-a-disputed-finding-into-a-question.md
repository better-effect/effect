# Turn a disputed finding into a question

<when>

- Your review requests changes in a round at or after <fact>limits:dispute-round</fact>.
- The author disputed a critical finding, or a critical finding repeats.
- A finding repeats only when the author had a round to answer it, left it unfixed and gave another way. An incomplete fix is no repeat.
- No written rule and no decision settles the finding.

</when>

<do>

- For each such finding: file one model decision with two options, yours and the option of the author, as `ai-sdlc/responsibilities/decide/file-a-model-decision.md` says. The effects `file-issue` and `add-dependency` of that file are the ones of this file: add them once, with each decision issue as a blocker of this item.
- Name each decision issue in its finding.

- When a line of `when` does not hold for a finding: file no decision for it. Request the change again, and name the rule, or the part of the fix that is missing.

</do>

<do-not>

- Do not repeat the finding for another round without a question.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/any-stage/request-changes.md`. It posts the verdict, moves the item to the state of its author and names the outcome. The author fixes the other findings meanwhile, and the review waits for the decision.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
