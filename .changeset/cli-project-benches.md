---
'@better-effect/cli': minor
---

The benchmark step of upgrade runs the project's own `*.bench.ts`, `*.bench.mts` and `*.bench.cts` files on the tree before the migration and on the migrated tree, and shows both results.

HarnessResult has the optional field benches.

New types: BenchComparison, BenchFailure, BenchSide, BenchTask and ProjectBenches.
