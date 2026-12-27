import { op, panic, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { guarded } from './airlocks/guard.ts';
import { encodedByZod } from './airlocks/zod.ts';
import { assertStandard, parseError } from './internal.ts';
import { NO_ENCODE_MESSAGE } from './messages.ts';
import type { ParseError } from './parse-error.ts';
import type { InferInput, InferOutput, StandardSchema } from './types.ts';

/**
 * A function that turns a typed value back into its input form and gives an op that can fail with a `ParseError`.
 * @see https://better-effect.dev/api/schema/Encoder
 */
export type Encoder<In, Out> = (value: Out) => Op<In, ParseError>;

type EncodeFn = (value: unknown) => unknown;

const ENCODER_KEY = Symbol.for('@better-effect/schema/encoder');

interface EncoderSlot {
  readonly owner: unknown;
  readonly encodeWith: EncodeFn;
}

function isEncoderSlot(candidate: unknown): candidate is EncoderSlot {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    'owner' in candidate &&
    'encodeWith' in candidate &&
    typeof candidate.encodeWith === 'function'
  );
}

function encoderOf(schema: StandardSchema): EncodeFn | undefined {
  const held = settleSync(
    (): unknown => Reflect.getOwnPropertyDescriptor(schema, ENCODER_KEY)?.value,
  );
  return held.kind === 'ok' && isEncoderSlot(held.value) && held.value.owner === schema
    ? held.value.encodeWith
    : undefined;
}

/**
 * Pairs a schema with a function that turns its output back into its input, so that `encode` can use the schema.
 * @see https://better-effect.dev/api/schema/codec
 */
export function codec<S extends StandardSchema>(
  schema: S,
  encodeWith: (value: InferOutput<S>) => InferInput<S> | Promise<InferInput<S>>,
): StandardSchema<InferInput<S>, InferOutput<S>> {
  assertStandard(schema, 'codec');
  const paired: StandardSchema<InferInput<S>, InferOutput<S>> = {
    '~standard': schema['~standard'],
  };
  return Object.defineProperty(paired, ENCODER_KEY, {
    value: Object.freeze({ owner: paired, encodeWith }),
  });
}

/**
 * Makes an encoder from a `codec` or a Zod schema: it turns a typed value back into its input form.
 * @see https://better-effect.dev/api/schema/encode
 */
export function encode<S extends StandardSchema>(
  schema: S,
): Encoder<InferInput<S>, InferOutput<S>> {
  assertStandard(schema, 'encode');
  const own = encoderOf(schema);
  const viaZod = own === undefined && schema['~standard'].vendor === 'zod';
  if (own === undefined && !viaZod) {
    return panic(new TypeError(NO_ENCODE_MESSAGE));
  }
  return (value) =>
    op<{ errors: ParseError }>('encode')(async (ctx) => {
      if (own !== undefined) {
        return await ctx.use(guarded(() => own(value)));
      }
      const done = await ctx.use(encodedByZod(schema, value));
      if ('issues' in done) {
        return ctx.fail(parseError(done.issues));
      }
      return done.value;
    });
}
