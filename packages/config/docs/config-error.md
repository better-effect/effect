# ConfigError

The failure of `config`: it lists every problem in `issues` and keeps the value that a source threw as `cause`.

```dts
export declare class ConfigError extends ConfigError_base<{
    readonly issues: readonly Issue[];
    readonly cause?: unknown;
    readonly message?: string;
}> {
    constructor(fields: {
        readonly issues: readonly Issue[];
        readonly cause?: unknown;
        readonly message?: string;
    });
}
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { config } from '@better-effect/config';
import { run } from '@better-effect/core';
import { z } from 'zod/mini';

const AppSchema = z.object({ HOST: z.string(), PORT: z.number() });

const outcome = await run(config(AppSchema, {}));
const paths = outcome.kind === 'failure' ? outcome.error.issues.map((issue) => issue.path) : [];

assert.deepEqual(paths, [['HOST'], ['PORT']]);
```
