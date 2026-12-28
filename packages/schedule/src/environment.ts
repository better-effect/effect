import { op } from '@better-effect/core';
import type { Op, OpContext, Result, RunContext } from '@better-effect/core';

export type Rc = OpContext<never, object>;

const readEnvironment = Object.freeze(
  op('environment')(async function environment(context) {
    return await Promise.resolve(context);
  }),
);

export function withEnvironment<A, E, R>(
  body: (rc: Rc, deps: R, ctx: RunContext | undefined) => Promise<Result<A, E>>,
): Op<A, E, R> {
  return async (deps, ctx) => {
    const seen = await readEnvironment({}, ctx);
    return seen.kind === 'ok' ? await body(seen.value, deps, ctx) : seen;
  };
}
