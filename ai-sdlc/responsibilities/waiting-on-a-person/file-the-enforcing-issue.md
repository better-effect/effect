# File the enforcing issue

<when>

- A decision record has no link to an issue that enforces it.

</when>

<do>

- When a tool can check the decision: create or reuse a lint or CI issue under the lint epic.
- Otherwise create or reuse a process issue.
- Link the enforcing issue from the decision record.
- On a decision issue that stays open with its answer, post a comment that is only the line `Enforced by #<n>`. `#<n>` is the enforcing issue and never a pull request. Post it after the answer, and only when no text on the issue asks for something else. It is your last comment there: any later text leaves the close to a person.
- For a naming decision: file the issue for its vocabulary entry in the same pass.

</do>

<then>

- Next: `ai-sdlc/responsibilities/waiting-on-a-person/post-an-answer.md` or `ai-sdlc/responsibilities/waiting-on-a-person/close-a-decision-issue.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/questions/every-decision-is-enforced.md`
- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`

</knowledge>
