# breaker

Stops calls to an op that keeps failing, and lets a trial call find out when it works again.

```dts
export declare function breaker(options?: BreakerOptions): <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | CircuitOpen, Deps<O>>;
```

## Examples

Two failures open this breaker. The third call does not run the op: it fails with `CircuitOpen`, which says how long to wait.

```ts
import { strict as assert } from 'node:assert';
import { NamedError, op, run } from '@better-effect/core';
import { breaker } from '@better-effect/schedule';

class PaymentDown extends NamedError('PaymentDown') {}

let calls = 0;

const charge = op<{ errors: PaymentDown }>('charge')(async (context) => {
  calls += 1;
  return context.fail(new PaymentDown());
});

const guarded = breaker({ failureThreshold: 2 })(charge);

await run(guarded);
await run(guarded);
const rejected = await run(guarded);

assert.equal(calls, 2);
assert.equal(rejected.kind === 'failure' && rejected.error.name, 'CircuitOpen');
```

With a `store`, give a `key`. Each breaker over the same store and key shares one state. `BreakerOptions` types the options, and `BREAKER_DEFAULTS` holds the values that you leave out.

```ts
import { strict as assert } from 'node:assert';
import { NamedError, op, run } from '@better-effect/core';
import { BREAKER_DEFAULTS, breaker } from '@better-effect/schedule';
import type { BreakerOptions, BreakerRecord } from '@better-effect/schedule';

class PaymentDown extends NamedError('PaymentDown') {}

const charge = op<{ errors: PaymentDown }>('charge')(async (context) =>
  context.fail(new PaymentDown()),
);

const store = new Map<string, BreakerRecord>();
const options: BreakerOptions = {
  ...BREAKER_DEFAULTS,
  failureThreshold: 1,
  store,
  key: 'payments',
};

assert.equal(BREAKER_DEFAULTS.failureThreshold, 5);

await run(breaker(options)(charge));
const rejected = await run(breaker(options)(charge));

assert.equal(store.get('payments')?.state, 'open');
assert.equal(rejected.kind === 'failure' && rejected.error.name, 'CircuitOpen');
```
