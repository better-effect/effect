# WIRE_DEFAULTS

The values that `wire` uses for `eager`, `onBuildFailure` and the deadline of `background` when the options leave them out.

```dts
export declare const WIRE_DEFAULTS: {
    readonly eager: false;
    readonly onBuildFailure: 'retry';
    readonly backgroundDeadline: 30000;
};
```

## Examples

The deadline of detached work is in milliseconds:

```ts
import { strict as assert } from 'node:assert';
import { WIRE_DEFAULTS } from '@better-effect/wire';

assert.equal(WIRE_DEFAULTS.backgroundDeadline, 30_000);
```
