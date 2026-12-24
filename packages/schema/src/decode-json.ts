import { panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { ParseError } from './parse-error.ts';
import type { InferOutput, StandardSchema } from './types.ts';

/**
 * Parses JSON text and checks the value against a Standard Schema, so bad text and a wrong shape both fail with a ParseError.
 *
 * @see https://better-effect.dev/api/schema/decodeJSON
 */
export const decodeJSON: <S extends StandardSchema>(
  schema: S,
) => (text: string) => Op<InferOutput<S>, ParseError> = Object.freeze(
  panic.bind(undefined, new TypeError('not implemented (RED placeholder)')),
);
