import { causeOf, settle } from '@better-effect/core';
import { invoke, reportEnding } from '@better-effect/kernel/internal';
import type { Op, Result, RunContext } from '@better-effect/core';

function forwardEnding(ctx: RunContext | undefined, ending: Result<unknown, unknown>): void {
  if (ending.kind === 'ok') return;
  const errors = ending.errors ?? [];
  const foreignAbort = ending.kind === 'aborted' && !Object.is(ending.reason, ctx?.signal?.reason);
  if (errors.length > 0 || foreignAbort) {
    reportEnding(ctx, { kind: ending.kind, value: causeOf(ending), errors });
  }
}

export async function settledRun<A, E, R>(
  target: Op<A, E, R>,
  deps: R,
  ctx: RunContext | undefined,
  attempt: number,
): Promise<Result<A, E>> {
  const settled = await invoke(settle(target), deps, { ...ctx, attempt });
  const ending = settled.kind === 'ok' ? settled.value : settled.error;
  forwardEnding(ctx, ending);
  return ending;
}
