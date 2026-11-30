/* eslint-disable @typescript-eslint/no-unused-vars -- stub: arguments come into use with the implementation */
// decode: a Standard Schema validator as an op. Stub: the real implementation comes with GREEN.
import type { Op } from '@better-effect/core';
import type { ParseError } from './parse-error.ts';
import type { InferOutput, StandardSchema } from './types.ts';

export type Decoder<Out> = (input: unknown) => Op<Out, ParseError>;

export function decode<S extends StandardSchema>(_schema: S): Decoder<InferOutput<S>> {
  throw new Error('not implemented');
}
