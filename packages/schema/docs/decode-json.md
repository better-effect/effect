# decodeJSON

Parses JSON text and checks the value against a Standard Schema, so bad text and a wrong shape both fail with a ParseError.

```dts
export declare function decodeJSON<S extends StandardSchema>(schema: S): (text: string) => Op<InferOutput<S>, ParseError>;
```

## Examples

An op reads an order from JSON text. It lists `ParseError` in its `errors`, so text that is not JSON ends the op with that failure:

```ts
import { op, run } from '@better-effect/core';
import { decodeJSON } from '@better-effect/schema';
import type { ParseError, StandardSchema } from '@better-effect/schema';

const Order: StandardSchema<unknown, { id: string }> = {
  '~standard': {
    version: 1,
    vendor: 'example',
    validate: (value) =>
      typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
        ? { value: { id: value.id } }
        : { issues: [{ message: 'an order needs a string id', path: ['id'] }] },
  },
};

const readOrderId = (text: string) =>
  op<{ errors: ParseError }>('readOrderId')(async (ctx) => {
    const order = await ctx.use(decodeJSON(Order)(text));
    return order.id;
  });

console.log(await run(readOrderId('{"id":"a1"}')));

const rejected = await run(readOrderId('{'));
if (rejected.kind === 'failure') {
  console.log(rejected.error.message);
}
```
