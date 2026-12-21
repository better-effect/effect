# One process PR at a time

- A process PR changes a hand-written process doc: `AGENTS.md`, `CLAUDE.md`, `ai-sdlc/**`, `.claude/**` or `.gemini/**`. A `linguist-generated=true` path does not count.
- Before an agent opens a process PR, it checks for an open process PR. When one is open, the agent puts its change into that PR when it is the author of that PR. Otherwise it waits until that PR merges, and opens its PR then.
- The rule binds the author of a new PR only. No agent closes a process PR because another one is open. The sweep names two open process PRs in its note, and a person decides the order of the merges.
- A person may open a process PR, or ask for one, at any time.
