# Verify without a change

## When

- The issue only reruns a stated check, and its dependencies are merged.
- Or another merged PR already meets every acceptance criterion.

## Do

- Rerun the check on the main branch.
- When it has no findings: post the "verified" marker with the commit, the file count and the command.
- For a delivered issue: name the PR that delivered it. Give the evidence for each criterion.
- Move the issue to plan review. Release the claim.
- When the check still has findings: write a normal plan.

## Do not

- Do not open a PR.

## Then

- Next state: plan review.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
