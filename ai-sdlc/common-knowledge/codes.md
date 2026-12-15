# Codes

- A code is a tag around an id. Each tag has one meaning, and each id leads to exactly one entry.
- The id is the file, a colon, then the key of the entry. In the file part, each dot is a folder.
- The file part starts at the folder of the tag, never at the folder of the file that holds the code. A code in a file under `claiming/` that names `limits` reads the limits file at the top of the knowledge folder, not a file in `claiming/`.
- `<action>` looks in the folder `ai-sdlc/setup/`, and in `ai-sdlc/repository/setup/` when that folder has no file of the name. Its entry is a shell command. Run it.
- The `<setup>` block at the end of the file that holds the code names the exact path of each setup file. Read the path there. Do not guess the folder.
- `<fact>` looks in the folder `ai-sdlc/common-knowledge/`. Its entry is one value. Use it.
- An entry is one line that starts with its key in backticks and a colon. A key is unique in its file.
- An action is never a tool of your session. Do not look for a tool with its name.

Sample 1: `<action>tracker:list-claims</action>`

1. The tag is `<action>`, so the folder is `ai-sdlc/setup/` or `ai-sdlc/repository/setup/`.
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
