---
'@better-effect/lint': patch
---

New rule `no-error-reporting-fields`, on at `warn` in `recommended` and at `error` in `strict` and `migrate-from-effect`. It reports `severity`, `exitCode`, `logLevel`, `ignore`, `ignored`, `silent` or `reportable` on a `NamedError` class or in its data type, because how an error is reported belongs at the edge (DL-135). The option `fieldNames` replaces the list of names.
