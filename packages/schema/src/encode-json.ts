import { panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { ParseError } from './parse-error.ts';
import type { InferOutput, StandardSchema } from './types.ts';

/**
 * Encodes a value with a schema and writes it as JSON text, so a cycle, a BigInt or a value with no JSON form fails with a ParseError.
 *
 * @see https://better-effect.dev/api/schema/encodeJSON
 */
export const encodeJSON: <S extends StandardSchema>(
  schema: S,
) => (value: InferOutput<S>) => Op<string, ParseError> = Object.freeze(
  panic.bind(undefined, new TypeError('not implemented (RED placeholder)')),
);
