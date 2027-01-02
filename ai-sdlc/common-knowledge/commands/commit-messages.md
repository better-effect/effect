# Commit messages

- When the issue has a `type:` label, use it for the issue title, PR title and implementation commit. Map `fix`, `feat` and `docs` directly. Map `test-gap` and `test-upkeep` to `test`, `restructure` to `refactor`, `cleanup`, `apply-rule` and `deps` to `chore`, and `gate` to `ci`. Preserve the test and backbone commit rules below.
- Tests: `test(<pkg>): <module> red`.
- Backbone: `test(<pkg>): <module> backbone`. Keep the type `test`: the test-scope check reads a commit of another type after the first `test` commit as a GREEN commit, and then it does not check the stubs.
- Implementation when no type label is present: `feat(<pkg>): …` or `fix(<pkg>): …`. When the plan or the PR title names another type, for example `refactor`, use that type. The commit hook accepts it.
- A plan without tests or a type label: `docs(...)` or `chore(...)`.
- A formatter-only commit has the trailer `Formatter-only: true`.
- A rename-only commit has one trailer `Rename-only: <old> -> <new>` for each name.
- Stage explicit paths.
