# ConfigSource

What `config` reads: a plain record or a `SourceFunction`.

```dts
export type ConfigSource = ConfigRecord | SourceFunction;
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { config } from '@better-effect/config';
import type { ConfigSource } from '@better-effect/config';
import { run } from '@better-effect/core';
import { z } from 'zod/mini';

const AppSchema = z.object({ HOST: z.string() });
const fromRecord: ConfigSource = { HOST: 'localhost' };
const fromFunction: ConfigSource = () => ({ HOST: 'localhost' });

const first = await run(config(AppSchema, fromRecord));
const second = await run(config(AppSchema, fromFunction));

assert.deepEqual(first, second);
```
