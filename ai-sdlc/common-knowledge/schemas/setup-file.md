# Schema: a setup file

- A setup file holds what belongs to one concrete tool or vendor. It is a file in `ai-sdlc/setup/`.
- Examples: the name of the session tool and its commands, the names of the models, the names of the standing sessions.
- A knowledge file states the rule in general words. It names its setup files inside the tags `<setup>` and `</setup>`.
- No task, route, responsibility or knowledge file names a product or a model. Only a setup file does.
- When the team changes a tool or a model, only setup files change.
- A setup file names no other process file.
