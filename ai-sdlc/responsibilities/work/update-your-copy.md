# Update your copy

<when>

- A task starts, or starts again.

</when>

<do>

- Write down the UTC time now: it is the start of this run. Do it once, when the task starts. The check for a live earlier run of your slot compares the newest beat of a claim with this time (`ai-sdlc/common-knowledge/claiming/list-candidates.md`).
- Fetch the main branch. Stand on its newest commit.
- When the fetch fails with `cannot lock ref 'refs/remotes/origin/…'`, a branch moved during the fetch. Most often it is a claim ref, but it can be any branch, for example a docs branch. Run the fetch again. When it fails again on the same ref, run the fetch once more, then stand on the newest `origin/main` when that ref was fetched.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/branches.md`

</knowledge>
