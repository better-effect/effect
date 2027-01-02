---
'@better-effect/lint': patch
---

`migrate-time` and `migrate-gen` rewrite Effect `Random` draws to `random()` from the op context. In a test, `Random.withSeed` becomes the run option `{ random: fakeRandom({ seed }) }`; the drawn values change.
