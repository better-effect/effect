# zod/mini cheat sheet

This page is checked against zod 4.6.7, the version that `packages/schema/package.json` pins. Every sample on it is type-checked and run in CI by the doc-sample gate. If a sample breaks after a zod upgrade, fix the page, not the gate.

Use it when you convert Valibot code, or when you write a new schema. `zod/mini` is the default validator of this repository.

## Import rule

Import `z` by name from `zod/mini`, and use only that `z` in the file.

- Write `import { z } from 'zod/mini';`.
- Never write `import * as z from 'zod/mini';`. The tree-shaking of the named import is the reason for `zod/mini`.
- Never import classic `zod` in a file that imports `zod/mini`. The two have different methods. A schema built with one does not take the methods of the other.
- `zod/mini` schemas have few methods. Wrap a schema with a function instead: `z.optional(schema)`, not `schema.optional()`.
- Add a rule with `.check(...)`: `z.string().check(z.minLength(3))`, not `z.string().min(3)`.

```ts
import { strict as assert } from 'node:assert';
import { z } from 'zod/mini';

const User = z.object({
  name: z.string(),
  age: z.number(),
  admin: z.optional(z.boolean()),
  nickname: z.nullable(z.string()),
});

type User = z.infer<typeof User>;

const ada: User = z.parse(User, { name: 'Ada', age: 36, nickname: null });
assert.deepEqual(ada, { name: 'Ada', age: 36, nickname: null });

const bad = z.safeParse(User, { name: 1 });
assert.equal(bad.success, false);
```

## Valibot to zod/mini

The left column is the Valibot call, and the right column is what to write instead.

| Valibot                              | zod/mini                               |
| ------------------------------------ | -------------------------------------- |
| `v.object({ ... })`                  | `z.object({ ... })`                    |
| `v.string()`                         | `z.string()`                           |
| `v.number()`                         | `z.number()`                           |
| `v.boolean()`                        | `z.boolean()`                          |
| `v.optional(schema)`                 | `z.optional(schema)`                   |
| `v.nullable(schema)`                 | `z.nullable(schema)`                   |
| `v.array(schema)`                    | `z.array(schema)`                      |
| `v.tuple([a, b])`                    | `z.tuple([a, b])`                      |
| `v.literal('x')`                     | `z.literal('x')`                       |
| `v.picklist(['a', 'b'])`             | `z.enum(['a', 'b'])`                   |
| `v.union([a, b])`                    | `z.union([a, b])`                      |
| `v.variant('kind', [a, b])`          | `z.discriminatedUnion('kind', [a, b])` |
| `v.pipe(v.string(), v.minLength(3))` | `z.string().check(z.minLength(3))`     |
| `v.pipe(v.string(), v.email())`      | `z.email()`                            |
| `v.pipe(a, v.transform(fn))`         | `z.pipe(a, z.transform(fn))`           |
| `v.pipe(v.string(), v.brand('Id'))`  | `z.string().brand<'Id'>()`             |
| `v.pick(object, ['a'])`              | `z.pick(object, { a: true })`          |
| `v.omit(object, ['a'])`              | `z.omit(object, { a: true })`          |
| `v.partial(object)`                  | `z.partial(object)`                    |
| `v.parse(schema, input)`             | `z.parse(schema, input)`               |
| `v.safeParse(schema, input)`         | `z.safeParse(schema, input)`           |
| `v.InferOutput<typeof schema>`       | `z.infer<typeof schema>`               |
| `v.InferInput<typeof schema>`        | `z.input<typeof schema>`               |

The samples below run each group of rows.

### Shapes and choices

`z.enum` takes the list that `v.picklist` takes. `z.discriminatedUnion` takes the key first, as `v.variant` does.

```ts
import { strict as assert } from 'node:assert';
import { z } from 'zod/mini';

const Point = z.tuple([z.number(), z.number()]);
const Tags = z.array(z.string());
const Role = z.enum(['admin', 'member']);
const Id = z.union([z.string(), z.number()]);
const Yes = z.literal('yes');

const Shape = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('circle'), radius: z.number() }),
  z.object({ kind: z.literal('square'), side: z.number() }),
]);

assert.deepEqual(z.parse(Point, [1, 2]), [1, 2]);
assert.deepEqual(z.parse(Tags, ['a']), ['a']);
assert.equal(z.parse(Role, 'admin'), 'admin');
assert.equal(z.parse(Id, 7), 7);
assert.equal(z.parse(Yes, 'yes'), 'yes');
assert.deepEqual(z.parse(Shape, { kind: 'square', side: 2 }), { kind: 'square', side: 2 });
assert.equal(z.safeParse(Role, 'owner').success, false);
```

### Checks, transforms and brands

A check goes in `.check(...)`. A string format such as an email is its own schema: `z.email()`. A transform sits between two schemas in `z.pipe`.

```ts
import { strict as assert } from 'node:assert';
import { z } from 'zod/mini';

const Name = z.string().check(z.minLength(3));
const Email = z.email();
const Count = z.pipe(z.string(), z.transform(Number));
const UserId = z.string().brand<'UserId'>();

assert.equal(z.parse(Name, 'Ada'), 'Ada');
assert.equal(z.safeParse(Name, 'Al').success, false);
assert.equal(z.parse(Email, 'ada@example.com'), 'ada@example.com');
assert.equal(z.safeParse(Email, 'not an email').success, false);
assert.equal(z.parse(Count, '42'), 42);

const id = z.parse(UserId, 'u1');
const copy: string = id;
assert.equal(copy, 'u1');
```

### Pick, omit and partial

These are functions. The mask lists the keys with `true`.

```ts
import { strict as assert } from 'node:assert';
import { z } from 'zod/mini';

const User = z.object({ name: z.string(), age: z.number(), password: z.string() });

const Public = z.omit(User, { password: true });
const NameOnly = z.pick(User, { name: true });
const Patch = z.partial(User);

assert.deepEqual(z.parse(Public, { name: 'Ada', age: 36 }), { name: 'Ada', age: 36 });
assert.deepEqual(z.parse(NameOnly, { name: 'Ada' }), { name: 'Ada' });
assert.deepEqual(z.parse(Patch, {}), {});
```

## Decode and encode with `@better-effect/schema`

`decode(schema)` returns a function from unknown input to an op. The op gives the output, or fails with a `ParseError` that lists every issue with its path.

```ts
import { strict as assert } from 'node:assert';
import { run } from '@better-effect/core';
import { decode, ParseError } from '@better-effect/schema';
import { z } from 'zod/mini';

const User = z.object({ name: z.string(), age: z.number() });

const good = await run(decode(User)({ name: 'Ada', age: 36 }));
assert.deepEqual(good, { kind: 'ok', value: { name: 'Ada', age: 36 } });

const bad = await run(decode(User)({ name: 1, age: 'x' }));
assert.equal(bad.kind, 'failure');
if (bad.kind === 'failure') {
  assert.ok(bad.error instanceof ParseError);
  assert.deepEqual(
    bad.error.issues.map((issue) => issue.path),
    [['name'], ['age']],
  );
}
```

`encode(schema)` runs a schema backwards. A `zod/mini` codec made with `z.codec` encodes on its own. For a one-way schema, such as a transform, `codec(schema, encodeWith)` adds the way back. Without it, `encode` throws a `TypeError` as soon as you call it.

```ts
import { strict as assert } from 'node:assert';
import { run } from '@better-effect/core';
import { codec, decode, encode } from '@better-effect/schema';
import { z } from 'zod/mini';

const DateText = z.codec(z.iso.datetime(), z.date(), {
  decode: (text) => new Date(text),
  encode: (date) => date.toISOString(),
});

const when = await run(encode(DateText)(new Date('2026-01-02T03:04:05.000Z')));
assert.deepEqual(when, { kind: 'ok', value: '2026-01-02T03:04:05.000Z' });

const Count = codec(z.pipe(z.string(), z.transform(Number)), (count) => String(count));

assert.deepEqual(await run(decode(Count)('42')), { kind: 'ok', value: 42 });
assert.deepEqual(await run(encode(Count)(42)), { kind: 'ok', value: '42' });
```

## Limits

- **JSON Schema:** `jsonSchema` from `@better-effect/schema` does not take a `zod/mini` schema. It is a type error, and a `TypeError` at run time, because `zod/mini` has no Standard JSON Schema part (#665). Use the `toJSONSchema` function of zod: `z.toJSONSchema(schema)`.
- **Just-in-time compiler:** zod builds a fast parser with `new Function`. Where the host forbids it, such as an edge runtime with a strict content policy, call `z.config({ jitless: true })` once at start-up.

```ts
import { strict as assert } from 'node:assert';
import { z } from 'zod/mini';

const User = z.object({ name: z.string() });

const document = z.toJSONSchema(User);
assert.equal(document.type, 'object');

z.config({ jitless: true });
assert.deepEqual(z.parse(User, { name: 'Ada' }), { name: 'Ada' });
```
