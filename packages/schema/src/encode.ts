import { op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { guarded } from './airlocks/guard.ts';
import { encodedByZod } from './airlocks/zod.ts';
import { assertStandard, parseError } from './internal.ts';
import { NO_ENCODE_MESSAGE } from './messages.ts';
import type { ParseError } from './parse-error.ts';
import type { InferInput, InferOutput, StandardSchema } from './types.ts';

export type Encoder<In, Out> = (value: Out) => Op<In, ParseError>;

type EncodeFn = (value: unknown) => unknown;

const ENCODER_KEY = Symbol.for('@better-effect/schema/encoder');

function isEncodeFn(candidate: unknown): candidate is EncodeFn {
  return typeof candidate === 'function';
}

function encoderOf(schema: StandardSchema): EncodeFn | undefined {
  if (!Object.hasOwn(schema, ENCODER_KEY)) {
    return undefined;
  }
  const stored: unknown = Reflect.get(schema, ENCODER_KEY);
  return isEncodeFn(stored) ? stored : undefined;
}

export function codec<S extends StandardSchema>(
  schema: S,
  encodeWith: (value: InferOutput<S>) => InferInput<S> | Promise<InferInput<S>>,
): StandardSchema<InferInput<S>, InferOutput<S>> {
  assertStandard(schema, 'codec');
  const paired: StandardSchema<InferInput<S>, InferOutput<S>> = {
    '~standard': schema['~standard'],
  };
  return Object.defineProperty(paired, ENCODER_KEY, { value: encodeWith });
}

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
