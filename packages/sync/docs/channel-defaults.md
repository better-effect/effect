# CHANNEL_DEFAULTS

The settings of a `channel` or a `close` call that omits them.

```dts
export declare const CHANNEL_DEFAULTS: Readonly<Required<ChannelOptions> & Required<Pick<CloseOptions, 'discard'>>>;
```

## Examples

`channel` and `close` use these values for each option that you leave out. The object is frozen, so no code can change a default for other callers.

```ts
import { strict as assert } from 'node:assert';
import { CHANNEL_DEFAULTS } from '@better-effect/sync';

assert.deepEqual(CHANNEL_DEFAULTS, { overflow: 'wait', discard: false, handOff: 'first' });
assert.equal(Object.isFrozen(CHANNEL_DEFAULTS), true);
```
