# Rename repair

a pure rename is one commit by one agent, with no RED/GREEN split. It uses the TypeScript rename and one `Rename-only: <old> -> <new>` trailer per name. The PR body proves the same spec titles and passing count, and a names-only diff. `frozen-tests` accepts it. Detail: `ai-sdlc/common-knowledge/pipeline/rename-repair.md`.
