import { op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { stringifyJSON } from './airlocks/json.ts';
import { encode } from './encode.ts';
import { assertStandard } from './internal.ts';
import type { ParseError } from './parse-error.ts';
import type { InferOutput, StandardSchema } from './types.ts';

/**
 * Encodes a value with a schema and writes it as JSON text, so a cycle, a BigInt or a value with no JSON form fails with a ParseError.
 *
 * @see https://better-effect.dev/api/schema/encodeJSON
 */
export function encodeJSON<S extends StandardSchema>(
  schema: S,
): (value: InferOutput<S>) => Op<string, ParseError> {
  assertStandard(schema, 'encodeJSON');
  const encoder = encode(schema);
  return (value) =>
    op<{ errors: ParseError }>('encodeJSON')(async (ctx) => {
      const written = stringifyJSON(await ctx.use(encoder(value)));
      if (written.kind === 'failure') {
        return ctx.fail(written.error);
      }
      if (written.kind === 'defect') {
        return panic(written.defect);
      }
      return written.value;
    });
}
