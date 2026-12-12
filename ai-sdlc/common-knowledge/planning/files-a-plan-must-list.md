# Files that a plan must list

- A change to a public export, or to the lint mapping or catalogue: the API map files.
- A new tool package: its package files, the test-group entry in `tools/project.json`, and the corresponding test in `tools/scripts/test/tools-test-groups.spec.ts`.
- A CLI generator: its source, tests for generated recipe count and module id union, and any registration files the tests name.
- A naming decision: its row in `tools/scripts/vocabulary.json`.
- A change to the lint catalogue: the generated rules page.
- A change to the message of a lint rule: its row in `packages/lint/test/support/catalogue-message-contracts-a.ts` or `-b.ts`. The spec that reads these rows is `packages/lint/test/catalogue-contracts.spec.ts`, not `catalogue.spec.ts`.
- A change to a public declaration in the tests: the API report and a changeset.
- A dogfood child that converts a source file: the changed-lint list, as an implementation file, with the path to add.
- A dogfood child that converts only test files: nothing more.
