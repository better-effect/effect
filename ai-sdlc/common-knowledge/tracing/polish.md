# Polish

- A polish pass reads the new trace notes and fixes the process files where agents guessed, searched or stopped.
- The polish issue has the label `kind:process-polish`. One is open at a time. Find it with `tracker.list-polish-issues`.
- The "polish" marker on that issue says up to which trace a pass worked. Nothing else keeps that state.
- Find the trace notes that are newer than the last pass with `tracker.list-new-traces`.
- A finding qualifies for a fix in one of these cases:
  - It names a file, a path or an action that does not exist, or a text that is cut off.
  - A route or a list has no line for the case that the agent met.
  - Two sessions or more met the same place.
- A finding that does not qualify stays "watch". A later pass fixes it when a second session meets it.
- A finding whose cause is in the code, a tool or the build is "not process". It gets an issue, not a process change.
- A finding that the main branch already fixed is "dropped". The marker lists it, so a person can see why it got no change.
- A polish change is a change to the process. So a person approves it. The merge of the PR is that approval.
- The polish worker works in the one open process PR. It opens a new one only when none is open.
- One pass fixes at most five findings. The rest wait for the next pass.
- Each fix names its trace notes, so a person can check the reason.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
