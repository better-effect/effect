# Commit messages

- Tests: `test(<pkg>): <module> red`.
- Backbone: `test(<pkg>): <module> backbone`. Keep the type `test`: the test-scope check reads a commit of another type after the first `test` commit as a GREEN commit, and then it does not check the stubs.
- Implementation: `feat(<pkg>): …` or `fix(<pkg>): …`. When the plan or the PR title names another type, for example `refactor`, use that type. The commit hook accepts it.
- A plan without tests: `docs(...)` or `chore(...)`.
- A formatter-only commit has the trailer `Formatter-only: true`.
- A rename-only commit has one trailer `Rename-only: <old> -> <new>` for each name.
- Stage explicit paths.
