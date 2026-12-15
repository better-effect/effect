# Repository values

- The process is reusable across repositories. It has three levels.
- The core is the same in every repository: `AGENTS.md`, `ai-sdlc/tasks/`, `ai-sdlc/routes/`, `ai-sdlc/responsibilities/` and `ai-sdlc/common-knowledge/`.
- The setup level changes with the choice of tools: `ai-sdlc/setup/`, one file for each tool, with the command of each action.
- The repository level is everything that one repository writes for itself, in `ai-sdlc/repository/`:
  - `knowledge/`: its rules. Examples: the code standards, the migration, the epics and its own checks.
  - `config/`: its values. Examples: the models and the slots.
  - `setup/`: the actions of its own tools.
- An action resolves in the setup level first, then in the setup folder of the repository level. A fact resolves in the common knowledge first, then in the knowledge and the config of the repository level.
- The core and the setup level hold no value of one repository: no model id, no slot name, no package name and no path of the product.
- No file of any level holds an issue or PR number, a question id, a decision id, a date or the story of a run.
- A team page or an epic is found by its tracker label: `ai-sdlc/common-knowledge/tracker/tracking-issues.md`.
- An example uses a placeholder, for example `#<n>`, `<slot>` or `<model id>`.
- A core file that needs a rule or a value of the repository links to its file in `ai-sdlc/repository/`. Each such file is an extension point: every repository provides it.
- A setup file links to the config of the repository level, and to no other file of that level.
- To use the process in another repository with the same tools, copy the core and the setup level, then write a new `ai-sdlc/repository/` folder. No core file changes.
