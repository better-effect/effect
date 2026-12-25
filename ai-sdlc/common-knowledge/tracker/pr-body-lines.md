# Lines in a PR body

- First line: `Closes #<n>`.
- Tests frozen: `RED-SHA: <sha>`. Only the test review writes or changes this line, when it freezes the tests. RED never writes it, also not after a RED amendment. It is the second line, just after the `Closes #<n>` line.
- The lines that this repository adds: `ai-sdlc/repository/knowledge/tracker.md`.
- The gate results: no worker writes them. The runner runs the gates before it pushes, so a pushed head has passed them. The check runs of the tracker hold the results.
- The name of each generator command that you ran.
