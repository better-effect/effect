# Codes

- A code is a tag around an id. The id has two parts: the file, then a colon, then the entry.
- In the file part, each dot is a folder. Add `.md` to the last part.
- `<action>tracker:list-claims</action>`: the file `ai-sdlc/setup/tracker.md`, the entry `list-claims`. The entry is a shell command. Run it.
- `<fact>tracker.markers:claim</fact>`: the file `ai-sdlc/common-knowledge/tracker/markers.md`, the entry `claim`. Use the value of the entry.
- `<fact>tracker.labels:plan</fact>` and `<fact>limits:lease</fact>` work the same way: a label, a limit.
- An entry is one line that starts with its key in backticks, then a colon: ``- `claim`: …``.
- An action is never a tool of your session. Do not look for a tool with its name.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
