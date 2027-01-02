# config

Makes an op that reads a source once for each run, checks a copy of it with a schema and gives the output of the validator, or one `ConfigError` with every problem.

```dts
export declare function config<S extends StandardSchema>(schema: S, source: ConfigSource): Op<InferOutput<S>, ConfigError>;
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { config } from '@better-effect/config';
import { run } from '@better-effect/core';
import { z } from 'zod/mini';

const AppSchema = z.object({ HOST: z.string(), PORT: z.coerce.number() });

const outcome = await run(config(AppSchema, { HOST: 'localhost', PORT: '8080' }));

assert.deepEqual(outcome, { kind: 'ok', value: { HOST: 'localhost', PORT: 8080 } });
```
