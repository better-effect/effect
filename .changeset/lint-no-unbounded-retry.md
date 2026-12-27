---
'@better-effect/lint': patch
---

The new rule `no-unbounded-retry` reports `times: Infinity` in a `retry` call outside code marked `@deprecated`, and names the fix. It is in the `strict` and `adopt` presets.
