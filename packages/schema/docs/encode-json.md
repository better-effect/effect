# encodeJSON

Encodes a value with a schema and writes it as JSON text, so a cycle, a BigInt or a value with no JSON form fails with a ParseError.

```dts
export declare function encodeJSON<S extends StandardSchema>(schema: S): (value: InferOutput<S>) => Op<string, ParseError>;
```

## Examples

An op writes a date as JSON text through a `codec` schema. It lists `ParseError` in its `errors`. A second schema keeps a `BigInt` in its encoded value, so writing it fails:

```ts
import { op, run } from '@better-effect/core';
import { codec, encodeJSON } from '@better-effect/schema';
import type { ParseError, StandardSchema } from '@better-effect/schema';

const DateValue: StandardSchema<unknown, Date> = {
  '~standard': {
    version: 1,
    vendor: 'example',
    validate: (value) =>
      typeof value === 'string'
        ? { value: new Date(value) }
        : { issues: [{ message: 'a date needs a string' }] },
  },
};

const Stamp = codec(DateValue, (date) => ({ at: date.toISOString() }));

const writeStamp = (date: Date) =>
  op<{ errors: ParseError }>('writeStamp')(async (ctx) => await ctx.use(encodeJSON(Stamp)(date)));

console.log(await run(writeStamp(new Date(0))));

const Count: StandardSchema<unknown, number> = {
  '~standard': {
    version: 1,
    vendor: 'example',
    validate: (value) =>
      typeof value === 'number' ? { value } : { issues: [{ message: 'a count needs a number' }] },
  },
};

const BigCount = codec(Count, (count) => BigInt(count));

const rejected = await run(encodeJSON(BigCount)(1));
if (rejected.kind === 'failure') {
  console.log(rejected.error.message);
}
```
