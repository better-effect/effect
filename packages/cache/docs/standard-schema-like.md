# StandardSchemaLike

The structural Standard Schema v1 validator that checks what a store gives back.

```dts
export interface StandardSchemaLike<Out> {
    readonly '~standard': {
        readonly version: 1;
        readonly vendor: string;
        readonly validate: (value: unknown) => {
            readonly value: Out;
            readonly issues?: undefined;
        } | {
            readonly issues: readonly unknown[];
        } | Promise<{
            readonly value: Out;
            readonly issues?: undefined;
        } | {
            readonly issues: readonly unknown[];
        }>;
        readonly types?: {
            readonly input: unknown;
            readonly output: Out;
        } | undefined;
    };
}
```

## Examples

A validator written by hand returns the value or a list of issues:

```ts
import { strict as assert } from 'node:assert';
import type { StandardSchemaLike } from '@better-effect/cache';

const text: StandardSchemaLike<string> = {
  '~standard': {
    version: 1,
    vendor: 'example',
    validate: (value) => (typeof value === 'string' ? { value } : { issues: ['not text'] }),
  },
};

assert.deepEqual(await text['~standard'].validate('hello'), { value: 'hello' });
assert.deepEqual(await text['~standard'].validate(1), { issues: ['not text'] });
```
