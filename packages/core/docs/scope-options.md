# ScopeOptions

The options of `scope`: how its children end and how long it waits for them.

```dts
export interface ScopeOptions {
    readonly onExit?: 'abort' | 'join';
    readonly abandonAfter?: number;
}
```

## Examples

`ScopeOptions` is the type of the second argument of `scope`. `onExit` says whether the scope aborts its children or waits for them when the body returns. `abandonAfter` is the most time in milliseconds that the scope waits for aborted children. It must be more than 0.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_ABANDON_AFTER, DEFAULT_ON_EXIT, op, run, scope } from '@better-effect/core';
import type { ScopeOptions } from '@better-effect/core';

const poll = op('poll')(async (ctx) => ctx.sleep(60_000));
const start = (options?: ScopeOptions) =>
  scope(async (group) => {
    group.spawn(poll);
    return 'started';
  }, options);

const defaults: ScopeOptions = { onExit: DEFAULT_ON_EXIT, abandonAfter: DEFAULT_ABANDON_AFTER };

assert.deepEqual(await run(start(defaults)), { kind: 'ok', value: 'started' });
assert.deepEqual(await run(start()), { kind: 'ok', value: 'started' });
assert.throws(() => start({ abandonAfter: 0 }), RangeError);
```

An `onExit` value that is not `'abort'` or `'join'` does not compile. `scope` also refuses it at run time:

```ts
import { strict as assert } from 'node:assert';
import { scope } from '@better-effect/core';
import type { ScopeOptions } from '@better-effect/core';

// @ts-expect-error -- `onExit` is 'abort' or 'join'
const options: ScopeOptions = { onExit: 'wait' };

assert.throws(() => scope(async () => 'done', options), RangeError);
```
