# SourceFunction

A source that `config` calls once for each run, with the signal of the run: it gives a record, a promise of one, or a `ConfigError` that fails the run.

```dts
export type SourceFunction = (signal: AbortSignal) => ConfigRecord | ConfigError | PromiseLike<ConfigRecord | ConfigError>;
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { ConfigError, config } from '@better-effect/config';
import type { SourceFunction } from '@better-effect/config';
import { run } from '@better-effect/core';
import { z } from 'zod/mini';

const failure = new ConfigError({ issues: [{ message: 'no settings file', path: ['file'] }] });
const missing: SourceFunction = () => failure;

const outcome = await run(config(z.object({ HOST: z.string() }), missing));

assert.equal(outcome.kind === 'failure' && outcome.error, failure);
```
