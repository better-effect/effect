# Review bugs

<when>

- You review code.

</when>

<do>

- Look for behaviour that is wrong for valid, invalid and exceptional input.
- Give each finding the input that shows the bug.
- Before you leave a function with a bug, check its sibling forms in this round, as `ai-sdlc/common-knowledge/review/findings.md` says. The next reviewer must find no second form of the same bug.
- Mark each finding critical or not critical.

</do>

<do-not>

- Do not report style. Style is not a bug.
- Do not report a bug that you cannot show with an input.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/code-review/write-findings-on-the-pr.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/bugs.md`
- `ai-sdlc/common-knowledge/review/findings.md`

</knowledge>
