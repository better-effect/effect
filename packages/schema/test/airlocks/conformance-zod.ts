import { throwNow } from '../../../kernel/test/support/ops.ts';
import { PASSWORD_MIN_LENGTH } from '../support/conformance-cases.ts';
import type { FamilySchemas } from '../support/conformance-cases.ts';

export async function loadClassicZodFixture(): Promise<{ readonly schemas: FamilySchemas }> {
  const { z } = await import('zod');

  function user() {
    return z.object({ name: z.string(), age: z.number() });
  }

  function isoDate() {
    return z.codec(z.iso.datetime(), z.date(), {
      decode: (text) => new Date(text),
      encode: (date) => date.toISOString(),
    });
  }

  const schemas: FamilySchemas = {
    jitless: () => z.config().jitless === true,
    user,
    refinedUser: (check) => user().refine(check),
    numberFromString: () => z.string().transform(Number),
    password: () => z.object({ password: z.string().min(PASSWORD_MIN_LENGTH) }),
    refinedString: (check) => z.string().refine(check),
    anything: () => z.unknown(),
    objectSet: () => z.set(z.object({ value: z.string() })),
    optionalValue: () => z.object({ value: z.string().optional() }),
    isoDate,
    datedObject: () => z.object({ at: isoDate() }),
    throwingCodec: (error) =>
      z.codec(z.string(), z.string(), {
        decode: (text) => text,
        encode: () => throwNow(error),
      }),
  };

  return { schemas };
}
