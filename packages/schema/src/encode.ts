// encode and codec.
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { assertStandard, parseError, untilAborted } from './internal.ts';
import type { ParseError } from './parse-error.ts';
import type { InferInput, InferOutput, StandardIssue, StandardSchema } from './types.ts';

export type Encoder<In, Out> = (value: Out) => Op<In, ParseError>;

type EncodeFn = (value: unknown) => unknown;

// Pairs a codec with its function; the validator itself is shared, so decode keeps working.
const encoders = new WeakMap<object, EncodeFn>();

export function codec<S extends StandardSchema>(
  schema: S,
  encodeWith: (value: InferOutput<S>) => InferInput<S> | Promise<InferInput<S>>,
): StandardSchema<InferInput<S>, InferOutput<S>> {
  assertStandard(schema, 'codec');
  const paired: StandardSchema<InferInput<S>, InferOutput<S>> = {
    '~standard': schema['~standard'],
  };
  encoders.set(paired, encodeWith);
  return paired;
}

const NO_ENCODE_HINT =
  'encode needs a validator that can run backwards: wrap the schema in codec(schema, encodeFn)';

// zod runs its codecs backwards through its public safeEncodeAsync; zod is an optional peer, loaded only when needed.
async function encodeWithZod(schema: StandardSchema, value: unknown): Promise<Encoded> {
  const zod = await import('zod/mini');
  if (!(schema instanceof zod.core.$ZodType)) {
    throw new TypeError('encode: a schema with vendor zod must be a zod/mini or zod schema');
  }
  const result = await zod.safeEncodeAsync(schema, value);
  return result.success ? { value: result.data } : { issues: result.error.issues };
}

type Encoded = { readonly value: unknown } | { readonly issues: readonly StandardIssue[] };

export function encode<S extends StandardSchema>(
  schema: S,
): Encoder<InferInput<S>, InferOutput<S>> {
  assertStandard(schema, 'encode');
  const own = encoders.get(schema);
  const viaZod = own === undefined && schema['~standard'].vendor === 'zod';
  if (own === undefined && !viaZod) {
    // Validating the program's value against the wire-side schema would be wrong: refuse at once.
    throw new TypeError(NO_ENCODE_HINT);
  }
  return (value) =>
    op<{ errors: ParseError }>('encode')(async (ctx) => {
      if (own !== undefined) {
        return await untilAborted(ctx.signal, own(value));
      }
      const done = await untilAborted(ctx.signal, encodeWithZod(schema, value));
      if ('issues' in done) {
        return ctx.fail(parseError(done.issues));
      }
      return done.value;
    });
}
