import { panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { NOT_ZOD_MESSAGE } from '../messages.ts';
import type { StandardIssue, StandardSchema } from '../types.ts';
import { guarded } from './guard.ts';

export type Encoded = { readonly value: unknown } | { readonly issues: readonly StandardIssue[] };

async function encodeWithZod(schema: StandardSchema, value: unknown): Promise<Encoded> {
  const zod = await import('zod/mini');
  if (!(schema instanceof zod.core.$ZodType)) {
    return panic(new TypeError(NOT_ZOD_MESSAGE));
  }
  const result = await zod.safeEncodeAsync(schema, value);
  return result.success ? { value: result.data } : { issues: result.error.issues };
}

export function encodedByZod(schema: StandardSchema, value: unknown): Op<Encoded> {
  return guarded(async () => await encodeWithZod(schema, value));
}
