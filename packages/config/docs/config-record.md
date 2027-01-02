# ConfigRecord

A record of configuration values, before the schema checks it.

```dts
export type ConfigRecord = Readonly<Record<string, unknown>>;
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { config } from '@better-effect/config';
import type { ConfigRecord } from '@better-effect/config';
import { run } from '@better-effect/core';
import { z } from 'zod/mini';

const record: ConfigRecord = { HOST: 'localhost' };

const outcome = await run(config(z.object({ HOST: z.string() }), record));

assert.deepEqual(outcome, { kind: 'ok', value: { HOST: 'localhost' } });
```
