# Repository values

- The process is reusable across repositories. It has two levels.
- The core is the same in every repository: `AGENTS.md`, `ai-sdlc/tasks/`, `ai-sdlc/routes/`, `ai-sdlc/responsibilities/` and `ai-sdlc/common-knowledge/`.
- The repository level is everything that one repository writes for itself:
  - `ai-sdlc/repository/knowledge/`: its rules. Examples: the code standards, the migration, the epics and its own checks.
  - `ai-sdlc/repository/config/`: its values. Examples: the models and the slots.
  - `ai-sdlc/setup/`: its tools, one file for each tool, with the command of each action.
- The core holds no value of one repository: no model id, no slot name, no package name and no path of the product.
- No file of either level holds an issue or PR number, a question id, a decision id, a date or the story of a run.
- A team page or an epic is found by its tracker label: `ai-sdlc/common-knowledge/tracker/tracking-issues.md`.
- An example in a core file uses a placeholder, for example `#<n>`, `<slot>` or `<model id>`.
- A core file that needs a rule or a value of the repository links to its file in `ai-sdlc/repository/`.
- To use the process in another repository, copy the core, then write a new `ai-sdlc/repository/` folder and a new setup folder. No core file changes.
