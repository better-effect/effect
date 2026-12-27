---
'@better-effect/wire': patch
'@better-effect/lint': patch
'@better-effect/cli': patch
---

`wire(map)` now returns a `Wiring`: the op that builds the deps, with `built` and a new `eager` option.
Breaking: `wire(map).deps` becomes `wire(map)`, and the type `Wired` becomes `Wiring`.
A wiring that is disposed before its first run no longer builds.
