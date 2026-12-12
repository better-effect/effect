# Repair a returned sync PR

## When

- A sync tracking issue has no state, and its newest marker is "sync return".

## Do

- Merge the main branch into the sync branch.
- Regenerate the mirror when Drive changed.
- Answer each review finding and each PR comment.
- Run the preflight. Push.
- Move the tracking issue back to code review.

## Do not

- Do not rebase. Do not force push.

## Then

- Next state: code review. A returned sync PR comes before a new sync.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/review/sync-pr.md`
- `ai-sdlc/common-knowledge/commands/merge-main.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
