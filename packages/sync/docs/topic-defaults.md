# TOPIC_DEFAULTS

The settings of a `topic` or a `close` call that omits them.

```dts
export declare const TOPIC_DEFAULTS: Readonly<Required<TopicOptions> & Required<Pick<CloseOptions, 'discard'>>>;
```

## Examples

A topic made without options holds each publish when a subscription is full, and replays nothing.

```ts
import { strict as assert } from 'node:assert';
import { TOPIC_DEFAULTS } from '@better-effect/sync';

assert.deepEqual(TOPIC_DEFAULTS, { overflow: 'wait', replay: 0, discard: false });
assert.equal(Object.isFrozen(TOPIC_DEFAULTS), true);
```
