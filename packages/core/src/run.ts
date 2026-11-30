// run: the only runner; it never rejects and resolves an Outcome (ok, failure, defect or aborted).
import { settle } from './outcome.ts';
import type { Op, Outcome, RunArgs, RunContext } from './types.ts';

export async function run<A, E, R>(
  target: Op<A, E, R>,
  ...args: RunArgs<R>
): Promise<Outcome<A, E>> {
  const [deps, ctx] = args as unknown as readonly [R | undefined, RunContext | undefined];
  try {
    const result = await settle(target)((deps ?? {}) as R, ctx);
    if (result.ok) {
      return result.value;
    }
  } catch (thrown) {
    return { kind: 'defect', error: thrown };
  }
  return { kind: 'defect', error: new TypeError('settle failed') };
}
