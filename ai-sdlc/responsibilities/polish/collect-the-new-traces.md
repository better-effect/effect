# Collect the new traces

<when>

- A polish pass starts.

</when>

<do>

- Find the open polish issue. When there is none, find the newest closed one.
- Read its newest "polish" marker. Its time is the start of this pass. With no marker, start one day back.
- Collect every "trace" marker that is newer than that time.
- From each one, keep each place of the kinds guess, search and stop: the file, what was missing, the item and the link of the note.

</do>

<do-not>

- Do not read a trace older than the start of this pass.
- Do not read the code of the items.

</do-not>

<then>

- There is no new place: `ai-sdlc/responsibilities/polish/record-the-polish-pass.md`.
- Otherwise: go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracing/polish.md`
- `ai-sdlc/common-knowledge/tracing/trace-note.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
