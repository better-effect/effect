# Behaviour rows per package

One `<package>.jsonl` per package, one line per row: `{"id":"B-…","kind":"spec|open|na"}`. The `behaviour-coverage` gate (`tools/scripts/behaviour-coverage.ts`) reads only these two fields: it counts the rows in scope for the package and reports which `spec` rows have no test named `[B-<id>]`; for packages listed in `tools/scripts/coverage-enforced.json` an uncovered row fails the gate.

The text of a row (target, upstream reference, statement) lives once, in `docs/architecture/specs/behaviour-ledger-all.jsonl`, keyed by the same id. Do not copy it here.

To bring a package in scope, add its rows to `<package>.jsonl`. A `spec` row that is deliberately left without a test goes into the allow-list `docs/architecture/specs/out-of-scope.json`, not here.
