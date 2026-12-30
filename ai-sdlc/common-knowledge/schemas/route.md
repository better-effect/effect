# Schema: a route

- A route only routes. It is a file in `ai-sdlc/routes/`.
- The title is "Route:", then the one thing that it switches on.
- The lines are inside the tags `<switch>` and `</switch>`.
- Each line has the form "When <condition>: read <one path>."
- A line can end with "go back to your task" in place of a path.
- The first line that is true wins.
- The last line starts with "Otherwise". It is the default.
- A route switches on one thing only. For a second thing, the default line names a second route.
- A route holds no work and no knowledge.
- Each line maps to a row of the transition table, or to a line that moves no stage: `ai-sdlc/common-knowledge/states/transition-table.md`.
