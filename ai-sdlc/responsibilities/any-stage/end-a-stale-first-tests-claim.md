# End a stale first tests claim

## When

- A sweep runs.
- A tests branch has had the "unclaimed branch" marker longer than the limit, with no claim marker. Or the lease of its claim is past.

## Do

- Stop the session that wrote to the branch. Read it back until no turn runs.
- Fetch the branch again.
- Post the "released" marker with the head commit of the branch.
- When you cannot find the session or cannot confirm that it stopped: do not end the claim. Ask a question.

## Do not

- Do not delete the branch.

## Then

- Next state: the same.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/claiming/write-fence-for-issue-n.md`
- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`
