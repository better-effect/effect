# AI SDLC

## How it works

- `AGENTS.md` is a switch on the prompt. It names one task.
- A task is a numbered list of files.
- A route is a switch. It names the next file.
- A responsibility does the work. It names its knowledge files.
- A task can name another task as a step.
- An agent never searches for a document. Each file names the next one.
- The runner lists the candidates, picks by the pick order, claims, makes the worktree and gives each worker one work order. The worker does the work and writes a result file. The runner does the effects and releases. No person assigns items: `ai-sdlc/common-knowledge/team-tools/work-order.md`.
- The sweep only collects the state and keeps it in order: branches, states and notes. It reports on sessions and starts none.
- A request that no line of `AGENTS.md` matches goes to the task for an unknown request. The agent plans the missing task and asks a person to approve it. It does not do the work first.
- Sections are inside tags, such as `<when>` and `<steps>`. Every link is a path in backticks from the root.
- The process heals itself: `ze-factory/jobs/heal/docs/task.md`. An agent finds repeated patterns, deadlocks and items in an unknown state. It proposes a change. A person approves it.
- A tool checks the files: `ze-factory/support/process-docs`. Its spec is `ze-factory/support/process-docs/test/process-doc.spec.ts`. Every link works. No file is dead. No chain of links leads back to its start.

## Words

- A task is what an agent can be asked to do.
- A route is one decision about where to go next.
- A responsibility is one thing that must get done.
- Knowledge is a fact that a responsibility needs.

## Folders

- `ai-sdlc/tasks/`
- `ze-factory/jobs/<job>/docs/`: the task and the files that only one job of the runner uses.
- `ai-sdlc/routes/`
- `ai-sdlc/responsibilities/`
- `ai-sdlc/common-knowledge/`: rules in general words. A rule names a tool action, such as <action>tracker:list-claims</action>. It holds no command.
- `ai-sdlc/repository/`: the level of this repository: `knowledge/` (its rules, one file for each topic), `config/` (the repository, the models, the slots), `setup/` (the actions of its own tools), `responsibilities/` (its own steps) and `steps/` (one task for each stage). The core names it only at the extension points of `ai-sdlc/common-knowledge/places/repository-values.md`.
- `ai-sdlc/setup/`: one file for each tool that any repository can use. It says which implementation the team uses and gives the command of each action.
- `ai-sdlc/humans-readme/`: pages for people. Agents do not load them.
- `ai-sdlc/inbox/`: what is not placed or not decided yet. Agents do not load it.

## Rules

- The schemas are in `ai-sdlc/common-knowledge/schemas/`. Each kind of file has one.
- The work on these files is itself a task: `ai-sdlc/tasks/maintain-the-process-docs.md`.
- A small model can check the files: `ai-sdlc/tasks/validate-the-process.md`.
