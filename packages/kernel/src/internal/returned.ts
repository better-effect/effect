// Internal helper: a handler may hand back a plain value or an op; an op is run next, anything else becomes the value.
import type { OpResult } from '../result.ts';
import { ok } from '../result.ts';
import type { Op, RunContext } from '../types.ts';
import { invoke } from './invoke.ts';

export async function runReturned(
  produced: unknown,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  const settled = await produced;
  if (typeof settled === 'function') {
    return invoke(settled as Op<unknown, unknown, unknown>, deps, ctx);
  }
  return ok(settled);
}
