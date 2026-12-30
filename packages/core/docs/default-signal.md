# DEFAULT_SIGNAL

The signal that an op sees when its run context gives none; it never aborts.

```dts
export declare const DEFAULT_SIGNAL: AbortSignal;
```

## Examples

`DEFAULT_SIGNAL` is the abort signal that an op sees in `ctx.signal` when the run context has no `signal`. It never aborts, so such a run stops only when the op ends. Pass the signal of an `AbortController` in the `signal` field of the run context to stop the run from outside.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_SIGNAL, op, run } from '@better-effect/core';

const signalOf = op('signalOf')(async (ctx) => ctx.signal);

assert.equal(DEFAULT_SIGNAL.aborted, false);
const plain = await run(signalOf);
assert.ok(plain.kind === 'ok' && plain.value === DEFAULT_SIGNAL);

const controller = new AbortController();
const seen = await run(signalOf, {}, { signal: controller.signal });
assert.ok(seen.kind === 'ok' && seen.value !== DEFAULT_SIGNAL);
controller.abort();
assert.ok(seen.kind === 'ok' && seen.value.aborted);
```
