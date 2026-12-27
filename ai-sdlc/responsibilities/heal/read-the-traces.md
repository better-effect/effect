# Read the traces

<when>

- The heal task runs.

</when>

<do>

- Make the trace report from the logs of the sessions since the last heal.
- Collect the <fact>tracker.markers:trace</fact> markers posted since the last heal.
- Join them: for each read off the path, each loop and each guess, search or stop, name the file and the reason.
- Keep each finding that shows up in two sessions or more.

</do>

<do-not>

- Do not change a process file here. A finding becomes a proposal.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracing/trace-report.md`
- `ai-sdlc/common-knowledge/tracing/trace-note.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
