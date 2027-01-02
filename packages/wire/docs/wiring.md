# Wiring

An op that returns the built dependencies, and a handle that takes detached work and disposes them.

```dts
export interface Wiring<F> extends Op<WiredDeps<F>, WireErrors<F>>, AsyncDisposable {
    readonly built: boolean;
    readonly waitUntil: (work: Work) => void;
    readonly shutdown: AbortSignal;
}
```

## Examples

`Wiring` is the value that `wire` returns. It is an op that builds its deps once, and it is `AsyncDisposable`: disposing it releases the deps. Its read-only property `built` is `true` while a completed build is current.

`await using` disposes the wiring at the end of its block. The flag `built` is `false` before the first run, `true` after a run builds the deps, and `false` again after the disposal:

```ts
import { strict as assert } from 'node:assert';
import { run } from '@better-effect/core';
import { wire } from '@better-effect/wire';

const app = wire({ greeting: () => 'hello', answer: () => 42 });

assert.equal(app.built, false);
{
  await using scoped = app;
  const result = await run(scoped);
  assert.deepEqual(result, { kind: 'ok', value: { greeting: 'hello', answer: 42 } });
  assert.equal(scoped.built, true);
}
assert.equal(app.built, false);
```

When a factory ends the build with a failure, `run` gives that failure and `built` stays `false`:

```ts
import { strict as assert } from 'node:assert';
import { NamedError, run } from '@better-effect/core';
import { wire } from '@better-effect/wire';
import type { FactoryContext } from '@better-effect/wire';

class SettingsMissing extends NamedError('SettingsMissing') {}

const missing = new SettingsMissing();

await using app = wire({
  settings: (_deps: object, { fail }: FactoryContext<SettingsMissing>): never => fail(missing),
});

const result = await run(app);

assert.deepEqual(result, { kind: 'failure', error: missing });
assert.equal(app.built, false);
```

`waitUntil` takes work that outlives the op that starts it, and `shutdown` is the signal of that work. Pass both to `run`. Disposal waits for the detached work before it releases a value:

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { wire } from '@better-effect/wire';

const log: string[] = [];
const app = wire({
  db: () => ({
    write: (line: string) => log.push(line),
    [Symbol.dispose]: () => log.push('closed'),
  }),
});
type Db = { readonly write: (line: string) => void };
const handler = op<{ deps: { db: Db } }>('handler')(async ({ deps: { db }, waitUntil }) => {
  waitUntil(
    op('audit')(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      db.write('audit');
    }),
  );
});

const built = await run(app);
assert.equal(built.kind, 'ok');
if (built.kind === 'ok') {
  await run(handler, built.value, { waitUntil: app.waitUntil, shutdown: app.shutdown });
}
await app[Symbol.asyncDispose]();

assert.deepEqual(log, ['audit', 'closed']);
```

The owner of the wiring awaits the disposal. A detached task that awaits the disposal of its own wiring waits for itself, so it can keep the disposal open for ever, also with a finite `deadline`. A task that must start the disposal has two safe forms: start it and return (each deadline, and the only form for `Infinity`), or race it with the signal of the task (a finite deadline).
