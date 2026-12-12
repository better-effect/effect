# End a stale first tests claim

<when>

- A sweep runs.
- A tests branch has had the "unclaimed branch" marker longer than the limit, with no claim marker. Or the lease of its claim is past.

</when>

<do>

- Stop the session that wrote to the branch. Read it back until no turn runs.
- Fetch the branch again.
- Post the "released" marker with the head commit of the branch.
- When you cannot find the session or cannot confirm that it stopped: do not end the claim. Ask a question.

</do>

<do-not>

- Do not delete the branch.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/write-fence-for-issue-n.md`
- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
