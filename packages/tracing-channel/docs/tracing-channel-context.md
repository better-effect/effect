# TracingChannelContext

The object that a subscriber gets with each event of one op.

```dts
export interface TracingChannelContext {
    readonly name: string;
    readonly attempt: number;
    outcome?: Result<unknown, unknown>['kind'];
    result?: unknown;
    error?: unknown;
}
```

## Examples

A listener gets the message as `unknown`. A type guard narrows it before the listener reads the fields. The values of `result` and `error` can hold private data.

```ts
import { strict as assert } from 'node:assert';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { op, run } from '@better-effect/kernel';
import { TRACING_CHANNEL_NAME, tracingChannel } from '@better-effect/tracing-channel';
import type { TracingChannelContext } from '@better-effect/tracing-channel';

function isOpEvent(message: unknown): message is TracingChannelContext {
  return typeof message === 'object' && message !== null && 'name' in message && 'attempt' in message;
}

const channelName = `tracing:${TRACING_CHANNEL_NAME}:asyncEnd`;
const lines: string[] = [];
const listener = (message: unknown): void => {
  if (!isOpEvent(message)) return;
  const { name, attempt, outcome } = message;
  lines.push(`${name} #${attempt}: ${outcome}`);
};
const greet = op('greet')(async () => Promise.resolve('hello'));

subscribe(channelName, listener);
await run(greet, {}, tracingChannel());
unsubscribe(channelName, listener);

assert.deepEqual(lines, ['greet #1: ok']);
```
