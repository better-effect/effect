import { settle } from '@better-effect/kernel';
import { NEVER_ABORTED_SIGNAL, invoke, reportEnding } from '@better-effect/kernel/internal';
import { okValue } from './ok-value.ts';
import type { Ok, Op, OpResult, Result, RunContext } from '@better-effect/kernel';

function endingValue<A, E>(outcome: Exclude<Result<A, E>, Ok<A>>): unknown {
  switch (outcome.kind) {
    case 'failure':
      return outcome.error;
    case 'defect':
      return outcome.defect;
    case 'aborted':
      return outcome.reason;
    default:
      return outcome satisfies never;
  }
}

function forwardEnding<A, E>(ctx: RunContext | undefined, outcome: Result<A, E>): void {
  if (outcome.kind === 'ok') {
    return;
  }
  const caller = ctx?.signal;
  const value = endingValue(outcome);
  if (outcome.kind !== 'failure' && caller?.aborted === true) {
    reportEnding(ctx, { kind: 'defect', value, errors: [caller.reason] });
    return;
  }
  if (outcome.errors !== undefined && outcome.errors.length > 0) {
    reportEnding(ctx, { kind: outcome.kind, value, errors: outcome.errors });
  }
}

export function shield<A, E, R>(target: Op<A, E, R>): NoInfer<Op<A, E, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<A, E>> => {
    const caller = ctx?.signal;
    caller?.throwIfAborted();
    const outcome = okValue(
      await invoke(settle(target), deps, { ...ctx, signal: NEVER_ABORTED_SIGNAL }),
    );
    forwardEnding(ctx, outcome);
    if (outcome.kind === 'ok' || outcome.kind === 'failure') {
      caller?.throwIfAborted();
    }
    return invoke(async () => Promise.resolve(outcome), deps, ctx);
  };
}
