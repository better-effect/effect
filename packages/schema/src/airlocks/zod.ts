import type { Op } from '@better-effect/core';
import type { StandardIssue, StandardSchema } from '../types.ts';
import { guarded } from './guard.ts';
import { refuseNotZod } from './refuse.ts';

export type Encoded = { readonly value: unknown } | { readonly issues: readonly StandardIssue[] };

async function encodeWithZod(schema: StandardSchema, value: unknown): Promise<Encoded> {
  const zod = await import('zod/mini');
  if (!(schema instanceof zod.core.$ZodType)) {
    return refuseNotZod();
  }
  const result = await zod.safeEncodeAsync(schema, value);
  return result.success ? { value: result.data } : { issues: result.error.issues };
}

export function encodedByZod(schema: StandardSchema, value: unknown): Op<Encoded> {
  return guarded(async () => encodeWithZod(schema, value));
}
