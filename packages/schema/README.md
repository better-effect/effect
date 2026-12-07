# @better-effect/schema

Standard Schema decode, encode and ParseError for @better-effect/core.

## Entry points

| Import path             | Contents                                                                       |
| ----------------------- | ------------------------------------------------------------------------------ |
| `@better-effect/schema` | `decode`, `encode`, `codec`, `jsonSchema`, `ParseError`, `formatIssues`, types |

## Validators

| Family     | Version | Non-generating mode           |
| ---------- | ------- | ----------------------------- |
| `zod`      | 4.6.7   | `z.config({ jitless: true })` |
| `zod/mini` | 4.6.7   | `z.config({ jitless: true })` |

Where generating code from strings is not allowed, switch the validator to its non-generating mode once, before the first schema runs. The conformance suite runs both families against one table of expected results with code generation disallowed. `@better-effect/schema` itself never generates code.

### zod

```ts
import { z } from 'zod';
z.config({ jitless: true });
```

### zod/mini

```ts
import { z } from 'zod/mini';
z.config({ jitless: true });
```

`zod/mini` schemas do not implement Standard JSON Schema, so `jsonSchema` throws for them; build their JSON Schema with zod's `toJSONSchema` ([#665](https://github.com/better-effect/effect/issues/665)).

## Thenable outputs

When a validator returns a thenable as its output, that very value is the `ok` value of the decode op, through `run` and through `settle`: it is not awaited. Reading it with `await` or `ctx.use` inside an op body adopts it, as `await` does everywhere in JavaScript.
