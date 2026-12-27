---
'@better-effect/lint': patch
---

`no-ambient-clock` also reports `crypto.randomUUID` and `crypto.getRandomValues` inside an op, so that the op takes its IDs and random bytes from the `ids` dep (DL-454).
