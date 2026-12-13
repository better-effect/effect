# Commit messages

- Tests: `test(<pkg>): <module> red`.
- Implementation: `feat(<pkg>): …` or `fix(<pkg>): …`. When the plan or the PR title names another type, for example `refactor`, use that type. The commit hook accepts it.
- A plan without tests: `docs(...)` or `chore(...)`.
- A formatter-only commit has the trailer `Formatter-only: true`.
- A rename-only commit has one trailer `Rename-only: <old> -> <new>` for each name.
- Stage explicit paths.
