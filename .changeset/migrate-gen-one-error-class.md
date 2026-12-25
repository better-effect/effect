---
'@better-effect/lint': patch
---

The `migrate-gen` rule adds the operand error to the spec when `Effect.catchTag` or `Effect.catchTags` handles the only error class, so the written op type-checks before the repair loop.
