// run: the only runner; it never rejects and resolves a Result (ok, failure, defect or aborted).
import { settle } from './outcome.ts';
import type { Result } from './result.ts';
import type { Op, RunArgs, RunContext } from './types.ts';

export async function run<A, E, R>(
  target: Op<A, E, R>,
  ...args: RunArgs<R>
): Promise<Result<A, E>> {
  const [deps, ctx] = args as unknown as readonly [R | undefined, RunContext | undefined];
  try {
    const result = await settle(target)((deps ?? {}) as R, ctx);
    if (result.kind === 'ok') {
      return result.value;
    }
  } catch (thrown) {
    return { kind: 'defect', defect: thrown };
  }
  return { kind: 'defect', defect: new TypeError('settle failed') };
}
