---
'@better-effect/lint': patch
---

The `migrate-*` rules read an imported name only where no parameter or local declaration hides it, also for a core builder, a core `orElse` handler and a static layer of an imported class. A type name such as `Effect.Effect` still means the import when only a value hides the name. In a file with Windows line ends, the text of a fix has Windows line ends too.
