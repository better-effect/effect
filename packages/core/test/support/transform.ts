/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { op } from '../../../kernel/src/op.ts';
import type { Op } from '../../../kernel/src/types.ts';

export const returns = <A>(value: A): Op<A> => op('returns')(async () => Promise.resolve(value));
export const failsWith = <E>(error: E): Op<never, E> =>
  op<{ errors: E }>('failsWith')(({ fail }) => fail(error));
export const throws = (thrown: Error): Op<never> =>
  op('throws')(async () => await Promise.reject(thrown));
