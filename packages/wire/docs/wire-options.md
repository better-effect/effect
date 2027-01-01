# WireOptions

The options of `wire`: a signal that aborts the build, what happens after a failed build, the `eager` option (default: `false`) for starting the build eagerly, a reporter for errors no run receives, and the options for detached work.

```dts
export interface WireOptions {
    readonly signal?: AbortSignal;
    readonly onBuildFailure?: 'retry' | 'keep';
    readonly eager?: boolean;
    readonly onError?: ErrorReporter;
    readonly background?: BackgroundOptions;
}
```

## Examples

`onError` receives an error once, when no run can still receive it. Without it, the error goes to `globalThis.reportError` when that is a function, else to `console.error`.

In the sample, an eager build fails and the wiring is disposed before any run, so the reporter gets the failure:

```ts
import { strict as assert } from 'node:assert';
import { setTimeout as sleep } from 'node:timers/promises';
import { panic } from '@better-effect/core';
import { wire } from '@better-effect/wire';

const reported: string[] = [];

const app = wire(
  { database: (): never => panic(new Error('connection refused')) },
  {
    eager: true,
    onError: (error) => {
      reported.push(String(error));
      console.log(`no run received: ${String(error)}`);
    },
  },
);

await sleep(0);
await app[Symbol.asyncDispose]();

assert.deepEqual(reported, ['Error: connection refused']);
```
