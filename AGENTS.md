# AGENTS.md

Take the first line that is true. Read only the file that it names. The same holds for each switch of a route: when two lines are true, the first one wins.

Each path in backticks starts at the root of the repository, in this file, in each file under `ai-sdlc/` and in each file under `ze-factory/jobs/<job>/docs/`. It never starts at the folder of the file that names it: a step of a task that names a route or a responsibility file opens that path as written, not a path under `ai-sdlc/tasks/`.

Text inside `<action>` or `<fact>` is a code. Resolve it as `ai-sdlc/common-knowledge/codes.md` says. The part before the colon is a file, and each dot in it is a folder. For example, <fact>limits:beat</fact> is the line of the key `beat` in `ai-sdlc/common-knowledge/limits.md`.

<switch>

- When the prompt names a work order: read `ai-sdlc/tasks/work-a-work-order.md`.
- When the prompt names a job order: read `ai-sdlc/tasks/work-a-job-order.md`.
- When the prompt asks for a sweep, or calls you the supervisor: read `ai-sdlc/tasks/run-a-sweep.md`.
- When the prompt asks for a triage of the backlog: read `ze-factory/jobs/triage/docs/task.md`.
- When the prompt asks you to route the open questions: read `ze-factory/jobs/questions/docs/task.md`.
- When the prompt asks you to watch the team, or calls you the watchdog: read `ai-sdlc/tasks/watch-the-team.md`.
- When the prompt asks which questions are open: read `ai-sdlc/tasks/run-the-question-desk.md`.
- When the prompt asks why a PR is blocked: read `ai-sdlc/tasks/explain-a-blocked-pr.md`.
- When the prompt asks for a naming pass: read `ai-sdlc/tasks/run-a-naming-pass.md`.
- When the prompt asks for a sync of the specs: read `ai-sdlc/tasks/sync-the-specs.md`.
- When the prompt asks you to polish the process from the traces: read `ze-factory/jobs/polish/docs/task.md`.
- When the prompt asks you to heal the process, or to look for patterns, deadlocks or items in an unknown state: read `ze-factory/jobs/heal/docs/task.md`.
- When the prompt asks you to validate the process: read `ai-sdlc/tasks/validate-the-process.md`.
- When the prompt asks for a change to this file, to a file under `ai-sdlc/` or to a file under `ze-factory/jobs/<job>/docs/`: read `ai-sdlc/tasks/maintain-the-process-docs.md`.
- When the prompt reports a bug or asks for a change to the product: read `ai-sdlc/tasks/record-a-request.md`.
- When the prompt asks one question about the code or the docs: read `ai-sdlc/tasks/research-a-question.md`.
- When the prompt names an issue or a PR: read `ai-sdlc/tasks/work-a-named-item.md`.
- Otherwise: read `ai-sdlc/tasks/plan-a-task-for-an-unknown-request.md`.

</switch>
