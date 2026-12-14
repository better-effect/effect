# Repository values

- The process is reusable across repositories. The core is `AGENTS.md` and every file under `ai-sdlc/` outside `ai-sdlc/setup/` and `ai-sdlc/inbox/`.
- The core holds no value of one repository: no issue or PR number, no question id, no decision id, no date, no story of a run, no model id and no slot name.
- A team page or an epic is found by its tracker label: `ai-sdlc/common-knowledge/tracker/tracking-issues.md`.
- The repository, its package names and paths, and its label names are in the setup folder `ai-sdlc/setup/`. A package name stays in a core file only where the rule is about that package, and then the setup folder defines it.
- The models and the slots of a machine are in its local `.env` file, never in the repository: `ai-sdlc/setup/models.md`.
- An example in a core file uses a placeholder, for example `#<n>`, `<slot>` or `<model id>`.
- To use the process in another repository, copy the core and write a new setup folder. No core file changes.
