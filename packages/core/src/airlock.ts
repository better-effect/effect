/* eslint-disable @typescript-eslint/no-unused-vars -- red stub: the options are read once GREEN lands */
// airlock: classifies every failure of a call that throws untyped errors (red stub: bodies throw until GREEN).
import type { Op } from './types.ts';

export interface AirlockOptions<E> {
  readonly classify: (thrown: unknown) => E;
}

export type Airlock<E> = <A>(call: (signal: AbortSignal) => PromiseLike<A> | A) => Op<A, E>;

export function airlock<E>(_options: AirlockOptions<E>): Airlock<E> {
  throw new Error('not implemented');
}
