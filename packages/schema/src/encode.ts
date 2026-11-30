/* eslint-disable @typescript-eslint/no-unused-vars -- stub: arguments come into use with the implementation */
// encode and codec. Stub: the real implementation comes with GREEN.
import type { Op } from '@better-effect/core';
import type { ParseError } from './parse-error.ts';
import type { InferInput, InferOutput, StandardSchema } from './types.ts';

export type Encoder<In, Out> = (value: Out) => Op<In, ParseError>;

export function encode<S extends StandardSchema>(
  _schema: S,
): Encoder<InferInput<S>, InferOutput<S>> {
  throw new Error('not implemented');
}

export function codec<S extends StandardSchema>(
  _schema: S,
  _encodeWith: (value: InferOutput<S>) => InferInput<S> | Promise<InferInput<S>>,
): StandardSchema<InferInput<S>, InferOutput<S>> {
  throw new Error('not implemented');
}
