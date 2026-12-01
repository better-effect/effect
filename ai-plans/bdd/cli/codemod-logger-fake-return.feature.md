# Feature: a test logger fake that returns a value still type-checks against the generated logger (T-1353)

Router run 3 ([endpoint.test.ts:85](../../../../zephyr-iac-ephemeral-be/lambda/stripe-webhook-router/test/endpoint.test.ts)): the codemod turns `Logger.layer([Logger.make(({ message }) => logs.push(String(message)))])` into a `log` factory whose `write` returns the number from `push`; tsc rejected it against the logger interface of the generated `src/migrated/log.ts`.

Finding: a function returning a number IS assignable to a method declared `: void`, so the interface needs no change. The router's TS2345 at line 85 is the factory map (with the `...{ log }` spread) handed to `run` as plain deps, which is T-1351.

Background:
- A real strict project that resolves `@better-effect/core`, the real lint plugin and the generated `src/migrated/log.ts`.

Scenario: the migrated fake that returns the pushed length type-checks (valid)
- Given a source with `Logger.layer([Logger.make(({ message }) => logs.push(String(message)))])` used as a `{ log: () => MigratedLogger }` layer
- When the codemod runs and `tsc --noEmit` runs on the result
- Then tsc exits with code 0 and reports no TS2345

Scenario: the generated logger keeps void returns (valid, characterization)
- Given the template text
- Then each of debug, info, warn and error is declared as returning `void`
- And `child` still returns the logger type

Scenario: a fake with a wrong parameter type is still rejected (invalid)
- Given a fake whose `info` takes a number
- When tsc runs
- Then tsc reports an error (the looser return type does not loosen the parameters)

Scenario: a second codemod run changes nothing (exceptional, idempotent)
- Given the file the first run wrote
- When the codemod runs again
- Then the text is the same

Unit tests are generated from this BDD description.
