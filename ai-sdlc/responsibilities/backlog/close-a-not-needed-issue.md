# Close a "not needed" issue

<when>

- A sweep runs.
- The newest plan review verdict approves a "not needed" plan.

</when>

<do>

- The job close-finished does this step with code. When the runner has that job, do nothing here: a person closes what the job leaves open.
- Close the issue as not planned. Link the verdict.

</do>

<do-not>

- Do not open a PR.

</do-not>

<then>

- Next state: closed, not planned.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/tracker-queries.md`

</knowledge>
