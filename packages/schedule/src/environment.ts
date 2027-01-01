import { op } from '@better-effect/core';
import type { Op, OpContext, Result, RunContext } from '@better-effect/core';

const readEnvironment = Object.freeze(
  op('environment')(async function environment(c) {
    return await Promise.resolve(c);
  }),
);

export function withEnvironment<A, E, R>(
  body: (
    deps: R,
    ctx: RunContext | undefined,
    rc: OpContext<never, object>,
  ) => Promise<Result<A, E>>,
): Op<A, E, R> {
  return async (deps: R, ctx?: RunContext) => {
    const seen = await readEnvironment({}, ctx);
    if (seen.kind !== 'ok') return seen;
    return body(deps, ctx, seen.value);
  };
}
