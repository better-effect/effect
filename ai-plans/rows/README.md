# Behaviour rows per package

One `<package>.jsonl` per package, one line per row: `{"id":"B-…","kind":"spec|open|na"}`. The `behaviour-coverage` gate (`packages/tools/behaviour-coverage/src/behaviour-coverage.ts`) reads only these two fields: it counts the rows in scope for the package and reports which `spec` rows have no test titled `[B-<id>]`. Such a row is a warning for the repository. It fails the gate when a file under `src` or `test` of the package (`packages/<package>/`) or the rows file of the package (`ai-plans/rows/<package>.jsonl`) is changed against the merge base. The tool cannot tie a row to one file, so the unit that it checks is the package.

The text of a row (target, upstream reference, statement) lives once, in `docs/specs/behaviour-ledger-all.jsonl`, keyed by the same id. Do not copy it here.

To bring a package in scope, add its rows to `<package>.jsonl`.

The gate runs with `--base origin/main`. A row is uncovered when no test **title** holds its `[B-<id>]`. A mention in a comment or a header does not count, and neither does a title under `skip`, `todo`, `skipIf`, `runIf` or `fails`. When the gate fails, add a test titled with each id it names. There is no allow list for a row and no list of enforced packages.
