import { settle } from '../outcome.ts';
import type { Result } from '../result.ts';
import type { Op, RunContext } from '../types.ts';
import { linkAbort } from './context.ts';

export const ADOPT_RUN: unique symbol = Symbol.for('@better-effect/kernel/adopt');

export class Adoption {
  constructor(readonly adopt: (name: string, work: Promise<unknown>) => void) {}
}

export interface Abandonable<A, E> {
  readonly answer: Promise<Result<A, E> | undefined>;
  readonly abandon: (reason: unknown) => void;
}

export function startAbandonable<A, E, R>(
  target: Op<A, E, R>,
  deps: R,
  ctx: RunContext | undefined,
): Abandonable<A, E> {
  const candidate = ctx === undefined ? undefined : Reflect.get(ctx, ADOPT_RUN);
  const adoption = candidate instanceof Adoption ? candidate : undefined;
  const controller = new AbortController();
  const unlink = linkAbort(ctx?.signal, controller);
  const work = settle(target)(deps, { ...ctx, signal: controller.signal });
  const answered = Promise.withResolvers<Result<A, E> | undefined>();
  // eslint-disable-next-line promise/prefer-await-to-then -- the answer must settle when the run finishes, without awaiting it
  work.then(
    (settled) => {
      unlink();
      answered.resolve(settled.value);
    },
    unlink,
  );
  return {
    answer: answered.promise,
    abandon: (reason) => {
      controller.abort(reason);
      answered.resolve(undefined);
      adoption?.adopt(target.name, work);
    },
  };
}
