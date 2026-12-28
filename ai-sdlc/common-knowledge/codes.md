# Codes

- A code is a tag around an id. Each tag has one meaning, and each id leads to exactly one entry.
- The id is the file, a colon, then the key of the entry. In the file part, each dot is a folder. The key is never a file name: the action `tracker:list-claims` is the key `list-claims` in the file `ai-sdlc/setup/tracker.md`; the key is not the name of a file.
- `<action>` looks in the folder `ai-sdlc/setup/`. When that folder has no such file or key, it looks in the setup folder of the repository level (`ai-sdlc/common-knowledge/places/repository-values.md`). Its entry is a shell command. Run it.
- `<fact>` looks in the folder `ai-sdlc/common-knowledge/`. Its entry is one value. Use it.
- An entry is one line that starts with its key in backticks and a colon. A key is unique in its file.
- An action is never a tool of your session. Do not look for a tool with its name.

Sample 1: `<action>tracker:list-claims</action>`

1. The tag is `<action>`, so the folder is `ai-sdlc/setup/`.
2. The file part is `tracker`. The file is `ai-sdlc/setup/tracker.md`.
3. The key is `list-claims`. Find the line that starts with ``- `list-claims`:``.
4. Run the command that the line holds, with the values that it asks for.

Sample 2: `<fact>tracker.markers:claim</fact>`

1. The tag is `<fact>`, so the folder is `ai-sdlc/common-knowledge/`.
2. The file part is tracker.markers. The file is `ai-sdlc/common-knowledge/tracker/markers.md`.
3. The key is `claim`. Find the line that starts with ``- `claim`:``.
4. Use its value: the text of the marker, `CLAIM stage=<state> worker=<agent id> …`.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
