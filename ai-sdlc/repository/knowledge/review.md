# Review rules of this repository

## Code Review Rules

Report every finding against a row of `docs/architecture/arc42/G8-platform-conventions.md` or an acceptance criterion of the issue. Give each finding as `path:line`, the row id, and a 5W1H fix. Check first: frozen paths untouched by GREEN, no `notImplemented()` stub left in `packages/*/src` or `tools/scripts` (`no-stubs` warns everywhere and fails in the merge queue and at the GREEN handoff), the 2000-added-line hard limit (aim for at most 1000; deleted lines are free; lines of `.spec.ts` files are not counted), one concern only.

## The shapes of a rule that reads code

- A plan or a change of a lint rule, a migrate rule or an automatic fix: check every row of the table "Syntax shapes" (`ai-sdlc/repository/knowledge/planning.md`) in the first round. Report all missing shapes in one finding. Do not report one shape for each round.

## A pattern that comes back

- A code pattern that review reports for the third time gets a lint rule. File an issue under the lint epic (`ai-sdlc/repository/knowledge/sources.md`), with a failing sample, a passing sample and a message that names the fix. Search for an open issue first.

## PRs that a person merges

- The PR that adds the development registry of running operations in `packages/core/src/internal/`.
- A change of the deploy configuration of `apps/website`.
- A change of the workflow that publishes benchmark results.
- A change of a secret or of a repository setting.

## Bug knowledge of this repository

- An expected error is returned with `fail(...)`. A thrown error outside the kernel is a bug.
- A `switch` over a union ends with `satisfies never`. A missing case is a bug.
