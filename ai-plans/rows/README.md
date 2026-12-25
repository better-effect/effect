# Behaviour rows per package

One `<package>.jsonl` per package, one line per row: `{"id":"B-…","kind":"spec|open|na","target":"…"}`. The `behaviour-coverage` gate (`packages/tools/behaviour-coverage/src/behaviour-coverage.ts`) reads these three fields: it counts the rows in scope for the package and reports which `spec` rows have no test titled `[B-<id>]`. Such a row is a warning for the repository. It fails the gate when a file under `src` or `test` of the package (`packages/<package>/`) or the rows file of the package (`ai-plans/rows/<package>.jsonl`) is changed against the merge base. The tool cannot tie a row to one file, so the unit that it checks is the package.

## The target of a row

Each `spec` row has a `target`: the export that its test calls. `open` and `na` rows need none. It is one string with one name, or more names joined with ` + `.

| What the test calls | `target` |
|---|---|
| an export of the package | `"lazy"` |
| a member of an exported type | `"Memoized.refresh"`: the name of the type, not of the function that returns it |
| an export of another package | `"schedule#repeat"` |
| more than one of these | `"lazy + schedule#repeat"` |

The gate reads the exports from the API report `packages/<package>/etc/<package>.api.md`. The members of a type that a package exports again from another package all count as there. When every name of a target exists, the row needs its test as above. Until then the row is a warning that names each missing export, also in a touched package. A `spec` row without a valid target, or a named package without an API report, ends the gate with exit 2.

A change that renames an export must also change the targets. If it does not, a row with a test stays covered and a row without one waits.

The text of a row (upstream reference, statement) lives once, in `docs/specs/behaviour-ledger-all.jsonl`, keyed by the same id. Do not copy it here.

To bring a package in scope, add its rows to `<package>.jsonl`.

The gate runs with `--base origin/main`. A row is uncovered when no test **title** holds its `[B-<id>]`. A mention in a comment or a header does not count, and neither does a title under `skip`, `todo`, `skipIf`, `runIf` or `fails`. When the gate fails, add a test titled with each id it names. There is no allow list for a row and no list of enforced packages.
