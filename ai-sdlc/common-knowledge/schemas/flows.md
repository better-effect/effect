# Schema: the flows

- A flow starts at one line of `AGENTS.md`.
- A flow link is a path in a step of a task, in a line of a switch, or in a "then" section.
- A knowledge link is a path in a "knowledge" section. It is not part of a flow.
- Every link is one path in backticks. The path starts at the root of the repository and ends with the Markdown file ending.
- Every link names a file that exists.
- No flow has a cycle: a file never leads back to itself through flow links.
- A task repeats with a plain sentence, such as "Start again at 2." That sentence is not a link.
- Every task, route and responsibility is on a flow from `AGENTS.md`.
- No file is dead: every file in the tasks, routes, responsibilities, knowledge, setup and decisions folders is reached from `AGENTS.md` through links.
- No chain of links of any kind leads back to its start.
- The name `AGENTS.md` in a text is not a link.
