// run: the only runner; it never rejects and resolves a Result (ok, failure, defect or aborted).
import { joinable } from './internal/join.ts';
import { settle } from './outcome.ts';
import type { Result } from './result.ts';
import type { Op, RunArgs, RunContext } from './types.ts';

export async function run<A, E, R>(
  target: Op<A, E, R>,
  ...args: RunArgs<R>
): Promise<Result<A, E>> {
  const [deps, ctx] = args as unknown as readonly [R | undefined, RunContext | undefined];
  // Without a host sink, detached work is joined: the run resolves after it has settled.
  const joined = joinable(ctx);
  try {
    const result = await settle(target)((deps ?? {}) as R, joined.ctx);
    if (result.kind === 'ok') {
      return result.value;
    }
  } catch (thrown) {
    return { kind: 'defect', defect: thrown };
  } finally {
    await joined.drain();
  }
  return { kind: 'defect', defect: new TypeError('settle failed') };
}
