# How an agent finds its documents, for a person

Agents do not load this page.

```
task = the line in AGENTS.md that matches the prompt        // a switch, with a default
for (step of the numbered list in the task) {
  if (step is a responsibility)  do its work
  if (step is a route)           take its first true line; read the file that it names
  // a responsibility ends with one next file, or "go back to your task"
}
```
