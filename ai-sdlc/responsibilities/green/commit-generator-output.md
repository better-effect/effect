# Commit generator output

<when>

- Your change leaves the committed output of a generator stale.

</when>

<do>

- Send your `change` and run no generator. The director runs the generator of each API report, of the doc pages of a package (`packages/*/docs/`) and of `.oxlintrc.json` when your change touches a source of that file. It puts the new output into the same commit.
- For another generated file, for example the rules page or the re-exports of the kit package, send a `run-tests` request for the spec that compares the committed file with the generator. When its report prints the whole new text, copy that text into the file.
- When the report does not print it, send a `run-tests` request whose `patch` holds your edits and a throwaway spec that calls the generator and prints its output. Copy that text from the log in `inputs/test-runs/`. Do not put the throwaway spec into your `change`.
- When no spec can call the generator, end with `blocked` and name the generator command and the stale file.
- In green, name the generator command in the PR body: add the effect `edit-pr-body` with the whole new body in a file of the run folder.

</do>

<do-not>

- Do not compose the output by hand. Copy only text that the generator printed.
- Do not mark new paths as generated. That needs a planned file entry.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
