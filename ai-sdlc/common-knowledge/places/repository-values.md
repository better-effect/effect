# Repository values

- The process is reusable across repositories. Three parts change from one repository to the next. The rest is the core: `AGENTS.md` and every file under `ai-sdlc/` outside these three parts and `ai-sdlc/inbox/`.
- `ai-sdlc/specific-knowledge/`: the knowledge of this repository. It is no setup: it holds rules, not commands or values. Examples: the code standards, the migration, the epics and the clean-room check.
- `ai-sdlc/setup/`: the configuration of this repository, one file for each tool, with the command of each action.
- The local `.env` file of each machine: the models and the slots.
- The core holds no value of one repository: no issue or PR number, no question id, no decision id, no date, no story of a run, no model id and no slot name.
- A team page or an epic is found by its tracker label: `ai-sdlc/common-knowledge/tracker/tracking-issues.md`.
- The repository, its package names and paths, and its label names are in the setup folder `ai-sdlc/setup/`. A package name stays in a core file only where the rule is about that package, and then the setup folder defines it.
- The models and the slots of a machine are in its local `.env` file, never in the repository: `ai-sdlc/setup/models.md`.
- An example in a core file uses a placeholder, for example `#<n>`, `<slot>` or `<model id>`.
- A core file that needs a rule of one repository links to its file in `ai-sdlc/specific-knowledge/`.
- No file of any part holds an issue or PR number, a question id, a decision id, a date or the story of a run.
- To use the process in another repository, copy the core, then write a new specific-knowledge folder and a new setup folder. No core file changes.
