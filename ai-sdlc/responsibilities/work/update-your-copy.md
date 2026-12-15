# Update your copy

<when>

- A task starts, or starts again.

</when>

<do>

- Write down the UTC time now: it is the start of this run. Make your run id from it, and write both in a file in the scratchpad directory of your session (`ai-sdlc/common-knowledge/claiming/runs-and-slots.md`). Do it once, when the task starts. A kept session makes a new run id at each start: the run id of an earlier start is not yours.
- Fetch the main branch. Stand on its newest commit.
- A kept session remembers the paths of an earlier start. Main can have moved a file since then. Open each process file by a link of a file that you read in this run, not by a path from the history of the session.
- Main can move later in the run. Before each hand-off, fetch main again. When a process file that your run read changed, read it again and follow the new text for the rest of the run. A `Base:` line or a measure names the commit that it ran on, also when main is newer.
- When the fetch fails with `cannot lock ref 'refs/remotes/origin/…'`, a branch moved during the fetch. Most often it is a claim ref, but it can be any branch, for example a docs branch. Run the fetch again. When it fails again on the same ref, run the fetch once more, then stand on the newest `origin/main` when that ref was fetched.
- When the checkout of main stops because an untracked file would be overwritten, the clone holds a file that main now tracks, often a leftover of another session. Move the file to your scratchpad directory. Do not delete it. Then stand on main again, and name the file and its new place in your trace note.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/branches.md`

</knowledge>
