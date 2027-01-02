# Open the sync PR

<when>

- The mirror is regenerated.

</when>

<do>

- When the decision index exists: run <action>build:test-project</action> for the project of the sync test. Push only when it passes.
- Run <action>build:preflight</action>.
- Open a tracking issue for the sync, in code review.
- Open the PR. It closes that issue. List the changed docs, the changed index pages among them, and, for each, the headings that changed.

</do>

<then>

- Next: `ai-sdlc/responsibilities/improve/tell-issues-what-changed.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/templates.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/review/sync-pr.md`
- `ai-sdlc/common-knowledge/commands/preflight.md`
- `ai-sdlc/repository/knowledge/sources.md`

</knowledge>
