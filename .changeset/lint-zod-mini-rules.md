---
'@better-effect/lint': patch
---

Add the `no-zod-classic-in-mini` rule (error) and the `prefer-zod-mini` rule (warn), which keep one flavour of zod in a project. `no-zod-classic-in-mini` reports a classic `zod` import next to `zod/mini`, and a classic method such as `.min()` on a `zod/mini` schema, and names the mini form to write. `prefer-zod-mini` reports a classic `zod` import in a project that sets `validator: 'zod/mini'`. The `recommended` and `strict` presets enable both rules; `migrate-from-effect` enables `no-zod-classic-in-mini` only. A project that keeps classic zod now gets the `prefer-zod-mini` warning (an error in `strict`) until it sets `validator: 'zod'` or turns the rule off.
