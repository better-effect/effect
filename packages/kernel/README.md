# @better-effect/kernel

The only better-effect code that may use raw primitives; @better-effect/core builds on it and re-exports its public names (DL-191, #854).

Status: private, not published until the owner says so.

## Members

Why each file may use raw primitives (reason letters of #855):

- a: throw or catch as control flow.
- b: create the cancellation graph.
- c: touch a host scheduler.
- d: hold module state the runtime needs.
- e: catch and classify foreign throwing code.
- f: define the base types.

| File                          | Member                            | Reason |
| ----------------------------- | --------------------------------- | ------ |
| `src/types.ts`                | base types                        | f      |
| `src/result.ts`               | `Result`                          | f      |
| `src/internal/fail-signal.ts` | fail marker                       | a      |
| `src/named-error.ts`          | `NamedError`, `TimeoutLimitError` | f, d   |
| `src/internal/context.ts`     | clock and abort plumbing          | b, c   |
| `src/internal/invoke.ts`      | call protocol                     | c, d   |
| `src/internal/ending.ts`      | lost-error channel                | d      |
| `src/internal/combine.ts`     | lost-error channel                | d      |
| `src/internal/join.ts`        | detached-work draining            | b, c   |
| `src/op.ts`                   | `op`                              | a      |
| `src/outcome.ts`              | settle                            | a      |
| `src/run.ts`                  | `run`                             | a      |
| `src/airlock.ts`              | `airlock`                         | e      |
| `src/scope.ts`                | `scope`                           | b      |
| `src/internal/returned.ts`    | returned-op runner                | a      |
| `src/unreachable.ts`          | `unreachable`                     | a      |
| `src/yield-now.ts`            | `yieldNow`                        | c      |
| `src/fake-clock.ts`           | fake clock                        | c, f   |

## Entry points

| Import path             | Contents                                 |
| ----------------------- | ---------------------------------------- |
| `@better-effect/kernel` | every export of the files above, by name |
