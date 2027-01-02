---
'@better-effect/cli': patch
---

`better-effect check` also type-checks the project and each project that its tsconfig references. A type error is a finding with the rule `tsc/TS<code>`; a compiler that fails, or a config that cannot be read, is `tsc/failed`. `CheckOptions.typecheck` turns the lane on for a direct call of `check`. `check --fix --agent` does not count errors that only its isolated checkout has.
