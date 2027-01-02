# One process PR at a time

- A process PR changes a hand-written process doc: `AGENTS.md`, `CLAUDE.md`, `ai-sdlc/**`, `.claude/**`, `.gemini/**` or `ze-factory/jobs/<job>/docs/**`. A `linguist-generated=true` path does not count.
- Before an agent opens a process PR, it checks for an open process PR. When one is open, the agent puts its change into that PR when it is the author of that PR. Otherwise it waits until that PR merges, and opens its PR then.
- A worker run has no input that lists the open PRs, and `search` finds issues only. Open the process PR and write `process PR check: not done` in its body. The sweep makes the check. A product PR takes no slot of this rule.
- The rule binds the author of a new PR only. No agent closes a process PR because another one is open. The sweep names two open process PRs in its note, and a person decides the order of the merges.
- A person may open a process PR, or ask for one, at any time.
