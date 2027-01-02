---
'@better-effect/lint': minor
'@better-effect/cli': minor
---

The upgrade rewrites tests of `@effect/vitest` to plain `vitest` tests: `it.effect` and `it.live` become `it` with `assertOk(await run(program, {}, { clock }))`, where an effect test gets its own `fakeClock()` and a live test gets none. Forms with no automatic rewrite, such as `it.layer` or `it.prop`, are reported. When the upgrade removes the plugin and the project declares no `vitest`, it adds `vitest` to `devDependencies`. A `TestClock` call now takes the fake clock that is in scope at the call, and is reported when there is none. A provided dependency is no longer mistaken for a clock because another test has a clock with the same name.
