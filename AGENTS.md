# AGENTS.md

Take the first line that is true. Read only the file that it names. The same holds for each switch of a route: when two lines are true, the first one wins.

Each path in backticks starts at the root of the repository, in this file and in each file under `ai-sdlc/`. It never starts at the folder of the file that names it: a step of a task that names a route or a responsibility file opens that path as written, not a path under `ai-sdlc/tasks/` (#3180).

Text inside `<action>` or `<fact>` is a code. Resolve it as `ai-sdlc/common-knowledge/codes.md` says. The part before the colon is a file, and each dot in it is a folder. For example, <fact>limits:beat</fact> is the line of the key `beat` in `ai-sdlc/common-knowledge/limits.md`. Two runs searched the tree for that file (#355, #772, 14 Dec).

<switch>

- When the prompt asks you to start a number of agents: read `ai-sdlc/tasks/start-agents.md`.
- When the prompt names one or more activities (planning, plan review, red, red review, green or code review): read `ai-sdlc/tasks/work-in-your-activities.md`.
- When the prompt asks you to run the team or to work unattended: read `ai-sdlc/tasks/run-the-team.md`.
- When the prompt asks for a sweep, or calls you the supervisor: read `ai-sdlc/tasks/run-a-sweep.md`.
- When the prompt asks you to watch the team, or calls you the watchdog: read `ai-sdlc/tasks/watch-the-team.md`.
- When the prompt asks which questions are open: read `ai-sdlc/tasks/run-the-question-desk.md`.
- When the prompt asks why a PR is blocked: read `ai-sdlc/tasks/explain-a-blocked-pr.md`.
- When the prompt asks for a naming pass: read `ai-sdlc/tasks/run-a-naming-pass.md`.
- When the prompt asks for a sync of the specs: read `ai-sdlc/tasks/sync-the-specs.md`.
- When the prompt asks you to polish the process from the traces: read `ai-sdlc/tasks/polish-the-process.md`.
- When the prompt asks you to heal the process, or to look for patterns, deadlocks or items in an unknown state: read `ai-sdlc/tasks/heal-the-process.md`.
- When the prompt asks you to validate the process: read `ai-sdlc/tasks/validate-the-process.md`.
- When the prompt asks for a change to this file or to a file under `ai-sdlc/`: read `ai-sdlc/tasks/maintain-the-process-docs.md`.
- When the prompt reports a bug or asks for a change to the product: read `ai-sdlc/tasks/record-a-request.md`.
- When the prompt asks one question about the code or the docs: read `ai-sdlc/tasks/research-a-question.md`.
- When the prompt names an issue or a PR: read `ai-sdlc/tasks/work-a-named-item.md`.
- Otherwise: read `ai-sdlc/tasks/plan-a-task-for-an-unknown-request.md`.

</switch>
