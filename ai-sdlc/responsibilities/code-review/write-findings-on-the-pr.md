# Write findings on the PR

<when>

- The checks of the code are done.

</when>

<do>

- Write each critical finding as a review comment on its line. A finding that is not critical gets no line comment: write it only in the verdict. A line comment opens a thread, and an open thread stops the merge.
- Give the rule or the criterion, and a 5W1H fix that the author can apply without a guess.
- Submit the review as a comment review: add the effect `review` with the review file.
- When no critical finding has a line (no critical finding, or only findings on the whole PR), submit no review. Put those findings in the verdict comment.

</do>

<do-not>

- Do not use the formal approval or the formal request for changes.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/code-review/tidy-the-review-threads.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/findings.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/commands/verdict-status.md`

</knowledge>
