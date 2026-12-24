# @better-effect/schema

Standard Schema decode, encode and ParseError for @better-effect/core.

## Entry points

| Import path             | Contents                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| `@better-effect/schema` | `decode`, `encode`, `decodeJSON`, `encodeJSON`, `codec`, `jsonSchema`, `ParseError`, `formatIssues`, types |

## Validators

| Family     | Version | Non-generating mode           |
| ---------- | ------- | ----------------------------- |
| `zod`      | 4.6.7   | `z.config({ jitless: true })` |
| `zod/mini` | 4.6.7   | `z.config({ jitless: true })` |
| `valibot`  | 1.5.0   | No configuration required     |

Where generating code from strings is not allowed, switch the validator to its non-generating mode once, before the first schema runs. The conformance suite runs all three families against one table of expected results with code generation disallowed. `@better-effect/schema` itself never generates code.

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

`zod/mini` schemas do not implement Standard JSON Schema, so `jsonSchema` throws for them; build their JSON Schema with zod's `toJSONSchema` (see [JSON Schema](#json-schema)).

### valibot

Valibot never generates code, so it needs no setup. The suite pins Valibot 1.5.0 as a dev dependency only. Valibot has no encoder of its own. Pair a schema with your own encode function through `codec(schema, encodeFn)`. When that function throws, the throw is a defect and `encode` does not turn it into a `ParseError`.

## JSON Schema

`jsonSchema(schema, { target })` reads the JSON Schema that the validator itself exposes through Standard JSON Schema. It has no converter of its own. A validator passes its own object, and the same object works for `decode` and for `jsonSchema`.

`zod` needs no wrapper. A bare `zod/mini` schema or a bare Valibot schema makes `jsonSchema` throw a `TypeError` that names the validator. Wrap them first.

```ts
import { toJSONSchema, z } from 'zod/mini';
import { decode, jsonSchema } from '@better-effect/schema';

const schema = toJSONSchema(z.object({ name: z.string() }));
const document = jsonSchema(schema);
const decoded = decode(schema);
```

`jsonSchema(toJSONSchema(schema))` is the form for `zod/mini`. Its `toJSONSchema` throws for a part that JSON Schema cannot express, such as a transform or a `Date`. Pass `{ unrepresentable: 'any' }` as its second argument to leave that part out.

```ts
import { toStandardJsonSchema } from '@valibot/to-json-schema';
import { object, string } from 'valibot';
import { decode, jsonSchema } from '@better-effect/schema';

const schema = toStandardJsonSchema(object({ name: string() }));
const document = jsonSchema(schema);
const decoded = decode(schema);
```

`jsonSchema(toStandardJsonSchema(schema))` is the form for Valibot. The suite pins `@valibot/to-json-schema` 1.8.0.

A check that a family cannot express is left out of the document by default, and `jsonSchema(schema, { strict: true })` throws. The suite pins each such case for each family.

String length counts differently. `zod` and `zod/mini` count code points, and their documents agree with them. Valibot counts UTF-16 code units, but its document counts code points, as every JSON Schema validator does. The suite pins this per validator version and does not decide the unit. The one place where a document rejects a value that its validator accepts:

| Family  | Case                         | Sample | Validator | Document |
| ------- | ---------------------------- | ------ | --------- | -------- |
| Valibot | text of length 2 to 3 (JS02) | 😀     | accepted  | rejected |

Every other difference makes the document looser than the validator, and the suite lists those too, so a new library version that changes one of them fails a named case.

## Thenable outputs

When a validator returns a thenable as its output, that very value is the `ok` value of the decode op, through `run` and through `settle`: it is not awaited. Reading it with `await` or `ctx.use` inside an op body adopts it, as `await` does everywhere in JavaScript.
