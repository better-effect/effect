# Lines in a PR body

- First line: `Closes #<n>`.
- Tests frozen: `RED-SHA: <sha>`. Only the test review writes or changes this line, when it freezes the tests. RED never writes it, also not after a RED amendment. It is the second line, just after the `Closes #<n>` line.
- The lines that this repository adds: `ai-sdlc/repository/knowledge/tracker/pr-body-lines.md`.
- The gate results: a `## Gate results` section. Its first line is `sha=<the head that the gates ran on>`. Then one line for each gate: `<gate or target>: pass` or `<gate or target>: fail <one-line cause>`. Replace an older section.
- The name of each generator command that you ran.
