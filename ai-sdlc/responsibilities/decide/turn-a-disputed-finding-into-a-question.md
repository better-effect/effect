# Turn a disputed finding into a question

<when>

- Your review requests changes in a round at or after <fact>limits:dispute-round</fact>.
- The author disputed a critical finding, or a critical finding repeats.

</when>

<do>

- For each such finding: add the effect `file-issue` for a model decision with two options, yours and the option of the author.
- Add the effect `add-dependency` with each decision issue as a blocker of this item (the `id` of its `file-issue` effect).
- Add the effect `comment` with the verdict. The author fixes the other findings meanwhile.

</do>

<do-not>

- Do not repeat the finding for another round without a question.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/decide/file-a-model-decision.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
