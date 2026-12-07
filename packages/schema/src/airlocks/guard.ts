import { airlock, unwrap } from '@better-effect/core';
import type { Airlock, Op } from '@better-effect/core';

function crash(thrown: unknown): never {
  return unwrap<never, never>({ kind: 'defect', defect: thrown });
}

const guard: Airlock<never> = Object.freeze(
  airlock<never>({ classify: crash, retryOnError: false }),
);

async function untilAborted<T>(
  signal: AbortSignal,
  pending: T | PromiseLike<T>,
): Promise<Awaited<T>> {
  signal.throwIfAborted();
  const gone = Promise.withResolvers<never>();
  const onAbort = (): void => {
    gone.reject(signal.reason);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([pending, gone.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

export function guarded<A>(call: () => A | PromiseLike<A>): Op<Awaited<A>> {
  return guard(async (signal): Promise<Awaited<A>> => untilAborted(signal, call()));
}
