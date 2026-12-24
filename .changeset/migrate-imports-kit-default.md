---
'@better-effect/lint': minor
'@better-effect/cli': minor
---

The migration imports from the kit subpaths, such as `@better-effect/kit/core`, by default. The option `importStyle: 'packages'` of the rule `migrate-imports` keeps the separate packages. A file that already uses one style keeps it. The lint rules, the repair stage and `check --fix` read kit subpaths as they read the separate packages.
