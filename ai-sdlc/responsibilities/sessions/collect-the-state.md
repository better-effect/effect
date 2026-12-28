# Collect the state

<when>

- A sweep or a watch starts.

</when>

<do>

- Read the team state file of your job order first. It holds the slots, the runs and the phases of this machine, and the start and end lines of each runner.
- Read the state of the team once: the open PRs, the merge queue, the claims, the issues of each state and the issues that wait on a person. Write each list into a file. Print only counts.
- Use this state for the whole pass.
- Read one item again just before you change it.

</do>

<do-not>

- Do not give an item to an agent. Each agent picks its own work.
- Do not start, wake or message a session.
- Do not do the work of an item yourself.
- Do not stop the pass because an output was cut. Read the file again in smaller parts.
- Do not keep a note of your own between passes. Each pass starts from the tracker and the team state file.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/reading-the-state.md`
- `ai-sdlc/common-knowledge/staffing/observer-reports.md`
- `ai-sdlc/common-knowledge/team-tools/runner.md`

</knowledge>
