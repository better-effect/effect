import { DEFAULT_SIGNAL, causeOf, settle } from '@better-effect/kernel';
import { invoke, reportEnding } from '@better-effect/kernel/internal';
import { okValue } from './ok-value.ts';
import type { Op, OpResult, Result, RunContext } from '@better-effect/kernel';

function forwardEnding<A, E>(ctx: RunContext | undefined, outcome: Result<A, E>): void {
  if (outcome.kind === 'ok') {
    return;
  }
  const caller = ctx?.signal;
  const value = causeOf(outcome);
  if (outcome.kind !== 'failure' && caller?.aborted === true) {
    reportEnding(ctx, { kind: 'defect', value, errors: [caller.reason] });
    return;
  }
  if (outcome.errors !== undefined && outcome.errors.length > 0) {
    reportEnding(ctx, { kind: outcome.kind, value, errors: outcome.errors });
  }
}

/**
 * Runs an op to its end without passing it the abort signal of the caller.
 * @see https://better-effect.dev/api/core/shield
 */
export function shield<A, E, R>(target: Op<A, E, R>): NoInfer<Op<A, E, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<A, E>> => {
    const caller = ctx?.signal;
    caller?.throwIfAborted();
    const outcome = okValue(await invoke(settle(target), deps, { ...ctx, signal: DEFAULT_SIGNAL }));
    forwardEnding(ctx, outcome);
    if (outcome.kind === 'ok' || outcome.kind === 'failure') {
      caller?.throwIfAborted();
    }
    return invoke(async () => Promise.resolve(outcome), deps, ctx);
  };
}
