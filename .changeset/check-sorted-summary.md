---
'@better-effect/cli': patch
'@better-effect/lint': patch
---

`better-effect check` prints its text and JSON findings sorted (errors before warnings, each by file, line, rule and message) and ends the text output with a summary line, `N errors, M warnings, K autofixable.`, which replaces the old count line. A finding of a rule that has no catalogue row adds one `be/catalogue-missing` error per rule. `@better-effect/lint` now exports `rowOf` and the `CatalogueRow` type. The source of `check` carries no doc blocks, so the `@better-effect/cli` API report only gains `(undocumented)` markers.
