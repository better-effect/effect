# Schema: a setup file

- A setup file holds what belongs to one concrete tool or vendor. It is a file in `ai-sdlc/setup/`.
- Examples: the name of the session tool and its commands, the names of the models, the names of the standing sessions.
- A setup file is for one abstract tool: the tracker, version control, the build tool, the session tool, the models.
- It says which implementation the team uses, and which one could be used in its place.
- It defines each action of the tool inside the tags `<actions>` and `</actions>`: the name `tool.action`, then the command.
- A knowledge file states the rule in general words and names an action in the form "tool.action". It holds no command.
- A knowledge file names its setup files inside the tags `<setup>` and `</setup>`.
- No task, route, responsibility or knowledge file names a product or a model. Only a setup file does.
- When the team changes a tool or a model, only setup files change.
- A setup file names no other process file.
- A workaround for a fault of a tool is in the command of its action or in the tool. No other process file holds shell guidance: `ai-sdlc/common-knowledge/healing/rule-changes.md`.
