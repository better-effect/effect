---
'@better-effect/lint': patch
---

The `typed` preset also enables seven typescript-eslint rules as errors in TypeScript files. They require type information.

- `await-thenable`: an op is a function, so write `await use(op)` inside an op and `await run(op, deps)` at the edge.
- `return-await`: write `return await` inside `try` only.
- `only-throw-error`: throw an `Error`, or return `fail(...)` of a named failure.
- `prefer-promise-reject-errors`: reject with an `Error`.
- `use-unknown-in-catch-callback-variable`: type a `.catch` parameter as `unknown`.
- `switch-exhaustiveness-check`: add the missing case, or end with `default: return x satisfies never;`.
- `no-implied-eval`: pass a function, not a string, to a timer.
