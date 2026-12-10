import { map, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { guarded } from './airlocks/guard.ts';
import { assertStandard, parseError } from './internal.ts';
import type { ParseError } from './parse-error.ts';
import type { InferOutput, StandardSchema } from './types.ts';

export type Decoder<Out> = (input: unknown) => Op<Out, ParseError>;

export function decode<S extends StandardSchema>(schema: S): Decoder<InferOutput<S>> {
  assertStandard(schema, 'decode');
  return (input) => {
    const validated = op<{ errors: ParseError }>('decode')(async (ctx) => {
      const result = await ctx.use(guarded(async () => schema['~standard'].validate(input)));
      if (result.issues !== undefined) {
        return ctx.fail(parseError(result.issues));
      }
      return result;
    });
    return Object.defineProperty(
      map(validated, ({ value }) => value),
      'name',
      { value: 'decode' },
    );
  };
}
