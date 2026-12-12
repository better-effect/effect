# AI SDLC

Draft. Not in use yet.

## How it works

- `AGENTS.md` is a switch on the prompt. It names one task.
- A task is a numbered list of files.
- A route is a switch. It names the next file.
- A responsibility does the work. It names its knowledge files.
- A task can name another task as a step.
- An agent never searches for a document. Each file names the next one.
- A request that no line of `AGENTS.md` matches goes to the task for an unknown request. The agent plans the missing task and asks a person to approve it. It does not do the work first.
- Sections are inside tags, such as `<when>` and `<steps>`. Every link is a path in backticks from the root.
- No flow has a cycle. A spec checks the links and the cycles: `tools/scripts/test/process-doc.spec.ts`.

## Words

- A task is what an agent can be asked to do.
- A route is one decision about where to go next.
- A responsibility is one thing that must get done.
- Knowledge is a fact that a responsibility needs.

## Folders

- `ai-sdlc/tasks/`
- `ai-sdlc/routes/`
- `ai-sdlc/responsibilities/`
- `ai-sdlc/common-knowledge/`
- `ai-sdlc/humans-readme/`: pages for people. Agents do not load them.
- `ai-sdlc/inbox/`: what is not placed or not decided yet. Agents do not load it.

## Rules

- The schemas are in `ai-sdlc/common-knowledge/schemas/`. Each kind of file has one.
- The work on these files is itself a task: `ai-sdlc/tasks/maintain-the-process-docs.md`.
- A small model can check the files: `ai-sdlc/tasks/validate-the-process.md`.
