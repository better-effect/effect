# Schema: a knowledge file

- A knowledge file holds facts that a responsibility needs. It is a file in `ai-sdlc/common-knowledge/<topic>/`, or in the folder `knowledge/` of the docs folder of the one job that uses it.
- The name is a noun phrase: `markers.md`, `pick-order.md`.
- It has a title and a list of facts. It has no "when", "do" or "then" tag.
- It holds the details: actions, label names, marker formats, numbers, formats.
- It names an action as `tool.action`. The command of the action is in the setup file of the tool.
- It names no product and no model. Those are in setup files, which it lists inside `<setup>` tags.
- It never names a responsibility or a task. Knowledge changes without a change to them.
- One topic folder holds one kind of knowledge: `commands/`, `tracker/`, `limits.md`.
