import { airlock, panic } from '@better-effect/core';
import type { Airlock, Op } from '@better-effect/core';
import { NOT_ZOD_MESSAGE } from '../messages.ts';
import type { StandardIssue, StandardResult, StandardSchema } from '../types.ts';

export type Encoded = { readonly value: unknown } | { readonly issues: readonly StandardIssue[] };

const guard: Airlock<never> = Object.freeze(
  airlock<never>({ classify: panic, retryOnError: false, abandonOnAbort: true }),
);

export function validatedBySchema<Out>(
  schema: StandardSchema<unknown, Out>,
  input: unknown,
): Op<StandardResult<Out>> {
  return guard(async () => schema['~standard'].validate(input));
}

export function encodedByCodec(
  encodeWith: (value: unknown) => unknown,
  value: unknown,
): Op<unknown> {
  return guard(() => encodeWith(value));
}

export function encodedByZod(schema: StandardSchema, value: unknown): Op<Encoded> {
  return guard(async (): Promise<Encoded> => {
    const zod = await import('zod/mini');
    if (!(schema instanceof zod.core.$ZodType)) {
      return panic(new TypeError(NOT_ZOD_MESSAGE));
    }
    const result = await zod.safeEncodeAsync(schema, value);
    return result.success ? { value: result.data } : { issues: result.error.issues };
  });
}
