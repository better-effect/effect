---
'@better-effect/lint': patch
---

Every fix and suggestion now keeps the comments inside the code that it replaces, or is withheld when a comment there is a directive; before, only the `migrate-*` rules did that. The fix of `migrate-error-handling` for `Effect.orElseSucceed` gives `orElse` a handler that returns an op. The fix of `migrate-schema` for the standard-schema formatter writes `formatIssues(error.issues)`, which leaves out the rejected input. A schema type and a service factory inside a function get code that compiles. The replacement texts of the Effect mapping name each `op` and compile. The rules now follow the scope of a name: a parameter or a local that hides `op`, `airlock`, `NamedError` or the core namespace is no longer read as the import.
