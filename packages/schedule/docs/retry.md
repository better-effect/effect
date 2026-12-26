# retry

Runs an op again after a retryable failure or value, up to the count and the policy; `times: Infinity` is for migrated retries, and `no-unbounded-retry` reports new uses outside deprecated code.

```dts
export declare function retry<O extends AnyOp>(target: O, options?: RetryOptions<ValueOf<O>, ErrorOf<O>>, ..._idempotency: RetrySafe<O>): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;
```

## Examples

`times: Infinity` sets no upper limit on the number of retries, so something else must end the loop. Here `retryOnError` names the one failure that is worth a retry, and the first `OrderRejected` ends the run. New code uses a finite `times`.

```ts
import { strict as assert } from 'node:assert';
import { NamedError, op, run } from '@better-effect/core';
import { retry } from '@better-effect/schedule';

class ServerBusy extends NamedError('ServerBusy') {}
class OrderRejected extends NamedError('OrderRejected')<{ readonly reason: string }> {}

let calls = 0;

const sendOrder = op<{ errors: ServerBusy | OrderRejected }>('sendOrder')(async (context) => {
  calls += 1;
  await Promise.resolve();
  if (calls < 3) return context.fail(new ServerBusy());
  return context.fail(new OrderRejected({ reason: 'sold out' }));
});

const result = await run(
  retry(sendOrder, { times: Infinity, delay: 10, retryOnError: 'ServerBusy' }),
);

assert.equal(calls, 3);
assert.equal(result.kind === 'failure' && result.error instanceof OrderRejected, true);
```

`times` is a safe integer of 0 or more, or `Infinity`. Any other value, such as `-1` or `NaN`, is a mistake in the code: `retry` throws a `RangeError` at the call, before the op runs.

```ts
import { strict as assert } from 'node:assert';
import { op } from '@better-effect/core';
import { retry } from '@better-effect/schedule';

let runs = 0;

const ping = op('ping')(async () => {
  runs += 1;
  return 'pong';
});

for (const times of [-1, Number.NaN]) {
  assert.throws(() => retry(ping, { times }), RangeError);
}

assert.equal(runs, 0);
```
