# The check of the process documents

- One tool does the checks of the validation: links, dead files, cycles, the form of each file, product names, commands and actions.
- CI runs the tool on each pull request.
- The director runs it: <action>build:process-docs-check</action>. It lists each problem with its file. A worker model reads that list and does not run the tool.
- The tool only reports. It fixes nothing.
- Each line of a `<switch>` block ends with a path in backticks and a period, or with the words "go back to your task." in lower case. A line with another end, "Go back to your task." included, is reported as "no target".
- The check `off-flow` reports a task, a route or a responsibility that no step, switch or "then" section reaches. A link in a knowledge section does not count.
- The check `paths` knows only paths under `ai-sdlc/`. No tool checks another path in backticks.
- The tool also reads the pages of each job, `ze-factory/jobs/<job>/docs/`. A page there is a link and is held to the rules of its kind.
- A path that starts with `ai-sdlc/` and ends with `.md`, in backticks, is a link, also in an example. An example link can make a cycle or keep a dead file alive. In an example, write the path without the backticks, or without its `ai-sdlc/` start.
- Text in backticks that starts with the name of a tool and a space is a command, also in an example. The names are the version control tool, the package manager, the tracker CLI, the runtime and its package runners. Write an example as a flag alone, for example `--paginate`, or name the action.
- Only a file under `setup/` names a product or a model: the tracker, the build tool, the package manager, the version control tool, an agent tool, a vendor or a model. The check reports it as "names a product or a model". In another file, name the role, for example "the build tool", or an action.
- A file under `common-knowledge/` must not hold a command of a tool. The check reports it as "holds a command". Put the command in an action of a setup file, and name the action in the knowledge file.

<setup>

- `ai-sdlc/repository/setup/build.md`

</setup>
