# tracingChannel

Makes the context field whose run hook publishes each named op on the Node.js `TracingChannel`.

```dts
export declare function tracingChannel(): Required<Pick<RunContext, 'runHook'>>;
```

## Examples

Spread the field into the context of a run. Without a subscriber, the hook only checks for subscribers and calls the op.

Another hook can wrap the tracing hook. It passes the same `name`, `deps` and `ctx`, and either the original `next` or, as here, a wrapper that calls it: `async (given, fields) => next(given, fields)`. A callable proxy of `next` works too. Call the tracing hook at once, and call `next` once.

In three cases only the original `next` keeps the metadata exact:

- the hook is called directly, with no run of the kernel that records lost errors;
- the wrapping hook waits before it forwards the call;
- `run` gets a frozen context that has `waitUntil`.

In these cases a replaced `next` hides the call from the tracing hook. The call still runs. The events then hold attempt 1, and an abort is reported as a defect.

The channels carry no bound stores.

```ts
import { strict as assert } from 'node:assert';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { op, run } from '@better-effect/kernel';
import type { RunHook } from '@better-effect/kernel';
import { TRACING_CHANNEL_NAME, tracingChannel } from '@better-effect/tracing-channel';

const traced = tracingChannel().runHook;
const forwarding: RunHook = async (name, deps, ctx, next) =>
  traced(name, deps, ctx, async (given, fields) => next(given, fields));

const channelName = `tracing:${TRACING_CHANNEL_NAME}:asyncEnd`;
const events: unknown[] = [];
const listener = (message: unknown): void => {
  events.push(message);
};
const greet = op('greet')(async () => Promise.resolve('hello'));

subscribe(channelName, listener);
const outcome = await run(greet, {}, { runHook: forwarding });
unsubscribe(channelName, listener);

assert.deepEqual(outcome, { kind: 'ok', value: 'hello' });
assert.deepEqual(events, [{ name: 'greet', attempt: 1, outcome: 'ok', result: 'hello' }]);
```
