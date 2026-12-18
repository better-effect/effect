# Commit and ask for the push

<when>

- The preflight passes.

</when>

<do>

- Stage explicit paths.
- Commit with the message form for an implementation.
- Add the effect `push` to the result. The runner runs the gates and pushes: `ai-sdlc/common-knowledge/team-tools/work-order.md`.

</do>

<do-not>

- Do not use a forbidden action of version control.
- Do not make a new commit when an adopted PR already does what the plan says.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/green/mark-the-pr-ready.md`, or `ai-sdlc/responsibilities/green/open-the-pr-without-tests.md` when no PR exists.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/commit-messages.md`
- `ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`

</knowledge>
