import { joinable } from './internal/join.ts';
import { settle } from './outcome.ts';
import type { Result } from './result.ts';
import type { Op, RunContext } from './types.ts';

export function run<A, E>(target: Op<A, E>, deps?: object, ctx?: RunContext): Promise<Result<A, E>>;
export function run<A, E, R>(target: Op<A, E, R>, deps: R, ctx?: RunContext): Promise<Result<A, E>>;
export async function run(
  target: Op<unknown, unknown, object>,
  deps?: object | null,
  ctx?: RunContext,
): Promise<Result<unknown, unknown>> {
  const joined = joinable(ctx);
  try {
    const result = await settle(target)(deps ?? {}, joined.ctx);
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
