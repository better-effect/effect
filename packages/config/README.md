# @better-effect/config

Schema-typed configuration for @better-effect/core ops.

## Entry points

| Import path             | Contents                       |
| ----------------------- | ------------------------------ |
| `@better-effect/config` | `config`, `ConfigError`, types |

## Example

`config(schema, source)` reads the source once for each run, checks it with any Standard Schema validator and gives the output of that validator.

```ts
import { run } from '@better-effect/core';
import { config } from '@better-effect/config';
import { coerce, object, string } from 'zod/mini';

const AppSchema = object({ HOST: string(), PORT: coerce.number() });
const outcome = await run(config(AppSchema, process.env));
```

When several values are wrong, one `ConfigError` lists every problem in `issues`. `config` converts no value itself: `coerce.number()` above belongs to the validator.

## Limit: the text of a validator

`config` adds no input value to the message or the JSON of a `ConfigError`. The message of a validator passes through as it is, and some validators repeat the input in it. Valibot, for example, writes `Expected string but received …`. Do not log a `ConfigError` for a secret field when its validator repeats the input.
