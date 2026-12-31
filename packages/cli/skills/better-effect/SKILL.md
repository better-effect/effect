---
name: better-effect
description: How to write operations, typed failures and airlocks with better-effect. Use it when you write or change code that uses @better-effect packages.
---

<!-- better-effect:start -->

# Agent guide

An airlock connects an operation to outside code and makes the possible failures explicit. Pick a task below, then use the matching line in its complete example.

## Tasks

| Task                                                 | Function     | Package                   | Example                                                                                               |
| ---------------------------------------------------- | ------------ | ------------------------- | ----------------------------------------------------------------------------------------------------- |
| Write an operation                                   | `op`         | `@better-effect/core`     | `const greet = op('greet')(async () => 'hello');`                                                     |
| Call an operation from another one                   | `op`         | `@better-effect/core`     | `const shout = op('shout')(async ({ use }) => (await use(greet)).toUpperCase());`                     |
| Declare a typed error                                | `NamedError` | `@better-effect/core`     | `class UserMissing extends NamedError('UserMissing')<{ readonly id: string }> {}`                     |
| Return a typed failure                               | `op`         | `@better-effect/core`     | `const refuse = op<Lookup>('refuse')(async ({ fail }) => fail(new UserMissing({ id: 'u1' })));`       |
| Give an operation its deps                           | `provide`    | `@better-effect/core`     | `const ready = provide(findUser, { users });`                                                         |
| Run an operation                                     | `run`        | `@better-effect/core`     | `const result = await run(ready);`                                                                    |
| Take the value or throw, at the edge of the app      | `unwrap`     | `@better-effect/core`     | `const text = unwrap(await run(greet));`                                                              |
| Change the value                                     | `map`        | `@better-effect/core`     | `const length = map(greet, (value) => value.length);`                                                 |
| Do something with the value and keep it              | `tap`        | `@better-effect/core`     | `const logged = tap(greet, (value) => console.log(value));`                                           |
| Change the error                                     | `mapError`   | `@better-effect/core`     | `const renamed = mapError(findUser, (error) => new LookupFailed({ cause: error }));`                  |
| Replace one named error with a value                 | `recover`    | `@better-effect/core`     | `const orGuest = recover(findUser, { UserMissing: () => 'guest' });`                                  |
| Run another operation after a failure                | `orElse`     | `@better-effect/core`     | `const orGreeting = orElse(findUser, () => greet);`                                                   |
| Get success or failure as a value                    | `asResult`   | `@better-effect/core`     | `const asValue = asResult(findUser);`                                                                 |
| Get every ending as a value, also defects and aborts | `settle`     | `@better-effect/core`     | `const everyEnding = settle(findUser);`                                                               |
| Run many, stop at the first failure                  | `all`        | `@better-effect/core`     | `const both = all([greet, findUser], { concurrency: 2 });`                                            |
| Run many, keep every result                          | `allSettled` | `@better-effect/core`     | `const everyResult = allSettled([greet, findUser]);`                                                  |
| Take the first success                               | `any`        | `@better-effect/core`     | `const firstSuccess = any([greet, shout]);`                                                           |
| Take the first to finish                             | `race`       | `@better-effect/core`     | `const firstToSettle = race([greet, shout]);`                                                         |
| Limit the time                                       | `timeout`    | `@better-effect/core`     | `const bounded = timeout(greet, 1_000);`                                                              |
| Start background work that cannot outlive its parent | `scope`      | `@better-effect/core`     | `const joined = scope(async (group) => group.spawn(greet).done, { onExit: 'join' });`                 |
| Pair a resource with its release step                | `resource`   | `@better-effect/core`     | `const opened = resource(greet, () => undefined);`                                                    |
| Finish a step even when the caller aborts            | `shield`     | `@better-effect/core`     | `const uncancelled = shield(greet);`                                                                  |
| Call a library or a platform                         | `airlock`    | `@better-effect/core`     | `const db: Airlock<PostgresFailure> = airlock({ classify: toPostgresFailure, retryOnError: false });` |
| Try again after a failure                            | `retry`      | `@better-effect/schedule` | `const retried = retry(greet, { times: 3, delay: 100 });`                                             |
| Retry a safe operation after a timeout               | `idempotent` | `@better-effect/core`     | `const repeated = retry(idempotent(timeout(greet, 1_000)), { times: 2 });`                            |
| Remember a result by key                             | `memo`       | `@better-effect/cache`    | `const remembered = memo((id: string) => op('lookup')(async () => id), { ttl: 60_000 });`             |
| Build the deps of the app                            | `wire`       | `@better-effect/wire`     | `const wiring = wire({ users: () => new Map([['u1', 'Ada']]) });`                                     |
| Control time in a test                               | `fakeClock`  | `@better-effect/test`     | `const clock = fakeClock();`                                                                          |

Use `join` when the parent must wait for its children to finish. Choose `abort` when any unfinished work should stop as the parent exits. Mark a call idempotent only after checking that repeating it is safe.

### Operations

```ts
import {
  all,
  allSettled,
  any,
  asResult,
  map,
  mapError,
  NamedError,
  op,
  orElse,
  provide,
  race,
  recover,
  resource,
  run,
  scope,
  settle,
  shield,
  tap,
  timeout,
  unwrap,
} from '@better-effect/core';

class UserMissing extends NamedError('UserMissing')<{ readonly id: string }> {}
class LookupFailed extends NamedError('LookupFailed')<{ readonly cause: unknown }> {}
interface Lookup {
  readonly errors: UserMissing;
  readonly deps: { readonly users: ReadonlyMap<string, string> };
}

const users = new Map([['u1', 'Ada']]);
const greet = op('greet')(async () => 'hello');
const shout = op('shout')(async ({ use }) => (await use(greet)).toUpperCase());
const refuse = op<Lookup>('refuse')(async ({ fail }) => fail(new UserMissing({ id: 'u1' })));
const findUser = op<Lookup>('findUser')(async ({ deps, fail }) => {
  return deps.users.get('u1') ?? fail(new UserMissing({ id: 'u1' }));
});
const ready = provide(findUser, { users });
const result = await run(ready);
const text = unwrap(await run(greet));
const length = map(greet, (value) => value.length);
const logged = tap(greet, (value) => console.log(value));
const renamed = mapError(findUser, (error) => new LookupFailed({ cause: error }));
const orGuest = recover(findUser, { UserMissing: () => 'guest' });
const orGreeting = orElse(findUser, () => greet);
const asValue = asResult(findUser);
const everyEnding = settle(findUser);
const both = all([greet, findUser], { concurrency: 2 });
const everyResult = allSettled([greet, findUser]);
const firstSuccess = any([greet, shout]);
const firstToSettle = race([greet, shout]);
const bounded = timeout(greet, 1_000);
const joined = scope(async (group) => group.spawn(greet).done, { onExit: 'join' });
const opened = resource(greet, () => undefined);
const uncancelled = shield(greet);
const built = [refuse, length, logged, renamed, orGuest, orGreeting, asValue, everyEnding];
const grouped = [both, everyResult, firstSuccess, firstToSettle, bounded, joined, opened];
console.log(result.kind, text, uncancelled.name, built.length, grouped.length);
```

### Retries, caching, dependencies and time

```ts
import { idempotent, op, run, timeout } from '@better-effect/core';
import { memo } from '@better-effect/cache';
import { retry } from '@better-effect/schedule';
import { fakeClock } from '@better-effect/test';
import { wire } from '@better-effect/wire';

const greet = op('greet')(async () => 'hello');
const retried = retry(greet, { times: 3, delay: 100 });
const repeated = retry(idempotent(timeout(greet, 1_000)), { times: 2 });
const remembered = memo((id: string) => op('lookup')(async () => id), { ttl: 60_000 });
const wiring = wire({ users: () => new Map([['u1', 'Ada']]) });
const clock = fakeClock();
const outcome = await run(remembered('u1'), {}, { clock });
console.log(outcome.kind, retried.length, repeated.length, wiring.built);
```

## Effect names

| Effect                     | better-effect                                                           | Note                                                           |
| -------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------- |
| `Effect.gen`               | `op`                                                                    | Use an async body and call other operations with `use`.        |
| `Effect.fn`                | `op`                                                                    | Use an async body and call other operations with `use`.        |
| `Effect.Effect`            | `Op`                                                                    | Give the value, error and dependency types.                    |
| `Effect.Success`           | `ValueOf`                                                               | Read the success type.                                         |
| `Effect.Error`             | `ErrorOf`                                                               | Read the typed failure.                                        |
| `Effect.Services`          | `Deps`                                                                  | Read the dependencies.                                         |
| `Effect.fail`              | `fail`                                                                  | Return the result of the context's `fail` call.                |
| `Effect.die`               | `throw`                                                                 | Reserve this for a defect.                                     |
| `Effect.map`               | `map`                                                                   | Return the new value.                                          |
| `Effect.tap`               | `tap`                                                                   | Keep the original value.                                       |
| `Effect.mapError`          | `mapError`                                                              | Change the failure type.                                       |
| `Effect.flatMap`           | a sequence of statements in one op body                                 | Await each call with `use`.                                    |
| `Effect.andThen`           | a sequence of statements in one op body                                 | Await each call with `use`.                                    |
| `Function.pipe`            | nested data-first calls                                                 | Name intermediate steps when nesting obscures the order.       |
| `Effect.catchAll`          | `orElse`                                                                | Return another operation.                                      |
| `Effect.catch`             | `orElse`                                                                | Return another operation.                                      |
| `Effect.catchTag`          | `recover` or `orElse`                                                   | Use the first for a value and the second for an operation.     |
| `Effect.catchTags`         | `recover` or `orElse`                                                   | Use the first for a value and the second for an operation.     |
| `Effect.either`            | `asResult`                                                              | Inspect a success or a typed failure.                          |
| `Effect.result`            | `asResult`                                                              | Inspect a success or a typed failure.                          |
| `Effect.exit`              | `settle`                                                                | Inspect every outcome, including a defect or cancellation.     |
| `Effect.catchCause`        | `settle`                                                                | Inspect every outcome, including a defect or cancellation.     |
| `Effect.tryPromise`        | `airlock`                                                               | Classify failures and forward the signal.                      |
| `Effect.promise`           | `airlock`                                                               | Classify failures and forward the signal.                      |
| `Effect.try`               | `airlock`                                                               | Classify failures and forward the signal.                      |
| `Effect.callback`          | `airlock`                                                               | Classify failures and forward the signal.                      |
| `Effect.all`               | `all`                                                                   | Set concurrency to 1 for sequential work.                      |
| `Effect.forEach`           | `all`                                                                   | Set concurrency to 1 for sequential work.                      |
| `Effect.race`              | `any`                                                                   | The first success wins. Use `race` for the first to finish.    |
| `Effect.raceAll`           | `any`                                                                   | The first success wins. Use `race` for the first to finish.    |
| `Effect.timeout`           | `timeout`                                                               | Pass milliseconds. Use the fallback option for an alternative. |
| `Effect.timeoutOrElse`     | `timeout`                                                               | Pass milliseconds. Use the fallback option for an alternative. |
| `Effect.fork`              | `scope`                                                                 | Use the group's `spawn` method.                                |
| `Fiber`                    | `scope`                                                                 | Use the group's `spawn` method.                                |
| `Effect.sleep`             | `sleep`                                                                 | Use the operation context and pass milliseconds.               |
| `Clock.currentTimeMillis`  | `now`                                                                   | Read the time from the operation context.                      |
| `Effect.retry`             | `retry`                                                                 | Choose a limit and delay.                                      |
| `Schedule.recurs`          | `retry`                                                                 | Set `times`.                                                   |
| `Schedule.spaced`          | `retry`                                                                 | Set `delay` in milliseconds.                                   |
| `Schedule.exponential`     | `exponential` with `retry`                                              | Pass the policy as the `policy` option.                        |
| `Effect.uninterruptible`   | `shield`                                                                | Protect only the step that must finish.                        |
| `Effect.provideService`    | `provide`                                                               | Pass the dependency by key.                                    |
| `Context.Tag`              | an interface plus a key in the deps type                                | Use that key in the operation body.                            |
| `Context.Service`          | an interface plus a key in the deps type                                | Use that key in the operation body.                            |
| `Layer.succeed`            | `wire`                                                                  | Add a factory for each dependency.                             |
| `Layer.effect`             | `wire`                                                                  | Add a factory for each dependency.                             |
| `Layer.merge`              | `wire`                                                                  | Add a factory for each dependency.                             |
| `ManagedRuntime.make`      | `wire` then `run`                                                       | Build once and reuse the dependencies.                         |
| `Effect.runPromise`        | `run`                                                                   | Unwrap at the boundary when the caller expects a rejection.    |
| `Effect.runPromiseExit`    | `run`                                                                   | Inspect the returned outcome.                                  |
| `Effect.runSync`           | no synchronous runner exists. Await `run`                               | Await the result at the application boundary.                  |
| `Effect.runFork`           | no synchronous runner exists. Await `run`                               | Await the result at the application boundary.                  |
| `Effect.acquireRelease`    | `resource`                                                              | Supply the release step and dispose with `await using`.        |
| `Effect.acquireUseRelease` | `resource`                                                              | Supply the release step and dispose with `await using`.        |
| `Effect.scoped`            | `resource`                                                              | Supply the release step and dispose with `await using`.        |
| `Data.TaggedError`         | `NamedError`                                                            | Use the error's name to tell failures apart.                   |
| `Cache.make`               | `memo`                                                                  | Choose a stable key and lifetime.                              |
| `TestClock`                | fakeClock passed to run(op, deps, { clock })                            | Advance time in the test.                                      |
| `Duration.millis`          | a number of milliseconds                                                | Multiply seconds by 1,000.                                     |
| `Duration.seconds`         | a number of milliseconds                                                | Multiply seconds by 1,000.                                     |
| `Option.Option`            | T or undefined or a tagged some/none data union, based on the type of T | Use a union when undefined is a valid value.                   |

For another name, look up its module in the [migration reference](https://github.com/better-effect/effect/blob/main/docs/migration/exports/).

## Wording rules

- Say “outbound airlock” when an operation calls a library and “inbound airlock” when a platform calls an operation.
- Use a bare noun for a factory and a verb for an action. Write plain US English. Spell words out except for `ms`, `op`, `deps` and `db`. Initialisms such as HTTP are fine.
- Express a timestamp in milliseconds since the Unix epoch.
- Name each error for what happened, such as `UniqueViolation`. Branch on its `name` field.

## Airlocks

### Outbound calls

1. Look for `airlocks/<library>.ts`. If it exists, call its operation through `use` and pass the signal to the library when supported.
2. For Postgres, MySQL or SQLite, start with `toDatabaseFailure` from the generated `airlocks/sql-failures.ts` when the upgrade command supplies it. See [SQL transaction airlocks](https://github.com/better-effect/effect/blob/main/docs/migration/sql-transaction-airlocks.md).
3. For a new classifier, declare one named error per failure, export their union and return a member for every input. Keep the classifier in a sibling module outside `airlocks/`. Put the airlock itself in `airlocks/<library>.ts`. The example combines both parts so you can run it on its own.
4. By default an airlock retries errors with `transient: true`. Mark a failure transient only when another attempt is safe and document why. Set `retryOnError: false` for a write that must run at most once.

```ts
import { strict as assert } from 'node:assert';
import { airlock, NamedError, run, settleSync } from '@better-effect/core';
import type { Airlock } from '@better-effect/core';

export class UniqueViolation extends NamedError('UniqueViolation')<{ readonly cause: unknown }> {
  readonly transient = false;
}
export class DatabaseError extends NamedError('DatabaseError')<{ readonly cause: unknown }> {
  readonly transient = false;
}
export type PostgresFailure = UniqueViolation | DatabaseError;

function toPostgresFailure(thrown: unknown): PostgresFailure {
  const code = settleSync(() => {
    if (typeof thrown === 'object' && thrown !== null && 'code' in thrown) return thrown.code;
    return undefined;
  });
  if (code.kind === 'ok' && code.value === '23505') {
    return new UniqueViolation({ cause: thrown });
  }
  return new DatabaseError({ cause: thrown });
}

const db: Airlock<PostgresFailure> = airlock({ classify: toPostgresFailure, retryOnError: false });

async function insertUser(signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  throw Object.assign(new Error('duplicate key'), { code: '23505' });
}

const result = await run(db((signal) => insertUser(signal)));
assert.equal(result.kind === 'failure' && result.error.name, 'UniqueViolation');
assert.equal(toPostgresFailure(null).name, 'DatabaseError');
const unreadable = {
  get code(): never {
    throw new Error('unreadable');
  },
};
assert.equal(toPostgresFailure(unreadable).name, 'DatabaseError');
```

### Inbound calls

Look for `airlocks/<platform>.ts` or start from the platform recipe. At the boundary, get the dependencies and request signal, then call `run(page, { db }, { signal: request.signal })`. Map success to a response and handle each named failure. Respect cancellation and send defects to the platform's error handler. Inside an operation use `use`.

For TanStack Query, give the query function the form `async ({ signal }) => unwrap(await run(ready, {}, { signal }))`. This passes cancellation through and returns a value or rejects.

## Do not add

- A fiber runtime or preemption. Use scoped work and cooperative cancellation.
- A style based on generators or `pipe`. Use async functions and plain statements.
- Our own schema system, HTTP stack, SQL client, logger or tracer. Use existing tools.
- Packages that depend on a particular outside library. Keep the library call in the application's recipe.
- A compiler plugin or fork. Use standard TypeScript and lint rules.
- A synchronous runner like `runSync`. Await `run` or use a plain function for a pure calculation.
- A CommonJS build. Publish ES modules.

<!-- better-effect:end -->
