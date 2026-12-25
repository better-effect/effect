import { map, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { parseJSONText } from './airlocks/json.ts';
import { decode } from './decode.ts';
import { assertStandard } from './internal.ts';
import type { ParseError } from './parse-error.ts';
import type { InferOutput, StandardSchema } from './types.ts';

/**
 * Parses JSON text and checks the value against a Standard Schema, so bad text and a wrong shape both fail with a ParseError.
 *
 * @see https://better-effect.dev/api/schema/decodeJSON
 */
export function decodeJSON<S extends StandardSchema>(
  schema: S,
): (text: string) => Op<InferOutput<S>, ParseError> {
  assertStandard(schema, 'decodeJSON');
  const decoder = decode(schema);
  return (text) => {
    const decoded = op<{ errors: ParseError }>('decodeJSON')(async (ctx) => {
      const parsed = parseJSONText(text);
      if (parsed.kind === 'failure') {
        return ctx.fail(parsed.error);
      }
      if (parsed.kind === 'defect') {
        return panic(parsed.defect);
      }
      return await ctx.use(map(decoder(parsed.value), (value) => ({ value })));
    });
    return Object.defineProperty(
      map(decoded, ({ value }) => value),
      'name',
      { value: 'decodeJSON' },
    );
  };
}
