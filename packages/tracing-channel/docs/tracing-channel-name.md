# TRACING_CHANNEL_NAME

The name of the `TracingChannel` on which each named op is published.

```dts
export declare const TRACING_CHANNEL_NAME = "better-effect:op";
```

## Examples

Each event has its own channel, named `tracing:<name>:<event>`. A subscriber of `asyncEnd` gets one event for each op that ends.

```ts
import { strict as assert } from 'node:assert';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { op, run } from '@better-effect/kernel';
import { TRACING_CHANNEL_NAME, tracingChannel } from '@better-effect/tracing-channel';

const channelName = `tracing:${TRACING_CHANNEL_NAME}:asyncEnd`;
const events: unknown[] = [];
const listener = (message: unknown): void => {
  events.push(message);
};
const greet = op('greet')(async () => Promise.resolve('hello'));

subscribe(channelName, listener);
await run(greet, {}, tracingChannel());
unsubscribe(channelName, listener);

assert.equal(TRACING_CHANNEL_NAME, 'better-effect:op');
assert.equal(events.length, 1);
```
