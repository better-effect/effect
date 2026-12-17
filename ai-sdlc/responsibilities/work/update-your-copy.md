# Update your copy

<when>

- A task starts, or starts again.

</when>

<do>

- Write down the UTC time now: it is the start of this run. Use the worker id named by your task or slot brief as the agent id in your run id; for a scheduled polish run, the worker id is `polish`, not the scheduled-task id. Make your run id from that agent id and the time, then write it to the file `run-id` in the scratchpad directory of your session, as `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says. Do it once, when the task starts. A kept session makes a new run id at each start: the run id of an earlier start is not yours.
- Form the run id before making the scratchpad directory. The scratchpad directory is the folder for temporary files that your session tool names in its prompt. When your session names none, use the folder that <action>vcs:scratchpad-dir</action> prints, passing it the full run id. It is the only fallback: do not make a timestamp-only folder or a folder of your own in the temporary folder of the system. Every file of a run that the repository does not track goes there: a body file, a test report, a copy of a plan. Never write it inside a worktree, also not under the hidden folder of version control: in a worktree, that entry is a file, not a folder.
- Fetch the main branch. Stand on its newest commit.
- Read each process file of this run from the disk when its step comes, also when your session read it in an earlier run. The main branch can change it between two runs. Text from the history of a kept session is no read.
- When the fetch fails with `cannot lock ref 'refs/remotes/origin/…'`, a branch moved during the fetch. Most often it is a claim ref, but it can be any branch, for example a docs branch. Run the fetch again. When it fails again on the same ref, run the fetch once more, then stand on the newest `origin/main` when that ref was fetched.
- When the checkout of main stops because an untracked file would be overwritten, the clone holds a file that main now tracks, often a leftover of another session. Move the file to your scratchpad directory. Do not delete it. Then stand on main again, and name the file and its new place in your trace note.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/branches.md`

</knowledge>
