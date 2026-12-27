---
'@better-effect/lint': patch
---

`migrate-concurrency` writes a block when `Fiber.interrupt` is the body of an `if`, an `else` or a loop with no braces. The wait for the fiber no longer runs outside that branch.
