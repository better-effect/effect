# Schema: the folders

- The root holds `AGENTS.md`.
- `ai-sdlc/` holds only `README.md` and folders.
- `ai-sdlc/tasks/`: one file for each task.
- `ai-sdlc/routes/`: one file for each switch.
- `ai-sdlc/responsibilities/`: one folder for each state or area, one file for each responsibility.
- `ai-sdlc/common-knowledge/`: one folder for each topic, one file for each concern.
- `ai-sdlc/setup/`: one file for each concrete tool or vendor.
- `ai-sdlc/humans-readme/`: pages for people.
- `ai-sdlc/inbox/`: what is not placed yet.
- `ze-factory/jobs/<job>/docs/`: the files that only one job of the runner uses. `task.md` is its task. Each other file beside it is a responsibility. `knowledge/` holds its knowledge files. Each file follows the schema of its kind.
- A file that two tasks use stays under `ai-sdlc/`.
- Every path in a file starts at the root: `ai-sdlc/...` or `ze-factory/jobs/...`.
