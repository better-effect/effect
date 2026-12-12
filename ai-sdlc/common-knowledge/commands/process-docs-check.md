# The check of the process documents

- One tool does the checks of the validation: links, dead files, cycles, the form of each file, product names, commands and actions.
- Run it: <action>build:process-docs-check</action>. It lists each problem with its file.
- The tool only reports. It fixes nothing.
- A file under `common-knowledge/` must not hold a command of a tool. The check reports it as "holds a command". Put the command in an action of a setup file, and name the action in the knowledge file.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
