# Lines in a PR body

- First line: `Closes #<n>`.
- Tests frozen: `RED-SHA: <sha>`. Only the test review writes or changes this line, when it freezes the tests. RED never writes it, also not after a RED amendment. It is the second line, just after the `Closes #<n>` line.
- A file from a move-only split: `EA-04 move-only`.
- A dogfood child: the `DOGFOOD:` line and a link to the first hand-edit commit.
- The gate results.
- The name of each generator command that you ran.
