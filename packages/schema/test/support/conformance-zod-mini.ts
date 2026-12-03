// The conformance schemas written with zod/mini. Test code only; frozen once committed.
import { z } from 'zod/mini';
import { PASSWORD_MIN_LENGTH } from './conformance-cases.ts';
import type { FamilySchemas, Refinement } from './conformance-cases.ts';

function userShape() {
  return { name: z.string(), age: z.number() };
}

function dateCodec() {
  return z.codec(z.iso.datetime(), z.date(), {
    decode: (text) => new Date(text),
    encode: (date) => date.toISOString(),
  });
}

function refined(check: Refinement) {
  return z.string().check(z.refine(check));
}

export const schemas: FamilySchemas = {
  jitless: () => z.config().jitless === true,
  user: () => z.object(userShape()),
  refinedUser: (check) => z.object(userShape()).check(z.refine(check)),
  numberFromString: () => z.pipe(z.string(), z.transform(Number)),
  password: () => z.object({ password: z.string().check(z.minLength(PASSWORD_MIN_LENGTH)) }),
  refinedString: refined,
  anything: () => z.unknown(),
  objectSet: () => z.set(z.object({ value: z.string() })),
  optionalValue: () => z.object({ value: z.optional(z.string()) }),
  isoDate: dateCodec,
  datedObject: () => z.object({ at: dateCodec() }),
  throwingCodec: (error) =>
    z.codec(z.string(), z.string(), {
      decode: (text) => text,
      encode: () => {
        throw error;
      },
    }),
};
