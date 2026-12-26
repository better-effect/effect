---
'@better-effect/wire': patch
---

A factory that reads a key listed after it in the `wire` map now waits for that key. Before, its body ran once with `undefined`.
