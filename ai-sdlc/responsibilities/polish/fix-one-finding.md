# Fix one finding

<when>

- You hold the claim on the polish issue.
- A finding is marked "fix" and is not done yet.

</when>

<do>

- Find the smallest change that gives the next agent the missing fact, path or link.
- Choose the kind of change on the route for process changes. Follow the schema of the file that you change.
- Write in the house style: one idea in one sentence, short sentences, plain words.
- Run the process check. It must find no problem.
- Commit the change. Name the finding and the trace notes in the message.

</do>

<do-not>

- Do not change anything outside `AGENTS.md` and `ai-sdlc/`.
- Do not add a decision id, a session id or a product name outside a setup file.
- Do not rewrite a file that works, only because you prefer other words.

</do-not>

<then>

- To choose the kind of change: `ai-sdlc/routes/process-docs-by-request.md`.
- After the commit: go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracing/polish.md`
- `ai-sdlc/common-knowledge/writing.md`
- `ai-sdlc/common-knowledge/commands/process-docs-check.md`
- `ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`

</knowledge>
