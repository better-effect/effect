import { ok, op } from '@better-effect/core';
import type { Op, RunContext } from '@better-effect/core';
import { assertStandard, parseError, untilAborted } from './internal.ts';
import type { ParseError } from './parse-error.ts';
import type { InferOutput, StandardSchema } from './types.ts';

export type Decoder<Out> = (input: unknown) => Op<Out, ParseError>;

export function decode<S extends StandardSchema>(schema: S): Decoder<InferOutput<S>> {
  assertStandard(schema, 'decode');
  return (input) => {
    const boxed = op<{ errors: ParseError }>('decode')(async (ctx) => {
      const result = await untilAborted(ctx.signal, schema['~standard'].validate(input));
      if (result.issues !== undefined) {
        return ctx.fail(parseError(result.issues));
      }
      return { output: result.value };
    });
    const unboxed = async (deps: Parameters<typeof boxed>[0], run?: RunContext) => {
      const ending = await boxed(deps, run);
      return ending.kind === 'ok' ? ok(ending.value.output) : ending;
    };
    return Object.defineProperty(unboxed, 'name', { value: 'decode' });
  };
}
