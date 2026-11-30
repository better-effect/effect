// outcome: settle classifies how an op ended (ok, failure, defect, aborted); asResult folds only the typed ending into a Result.
import { withSink } from './internal/ending.ts';
import { invoke } from './internal/invoke.ts';
import { ok } from './result.ts';
import type { OpResult, Result } from './result.ts';
import type { Op, RunContext } from './types.ts';

function withLost<T extends object>(ending: T, lost: readonly unknown[] | undefined): T {
  return lost === undefined || lost.length === 0 ? ending : { ...ending, errors: lost };
}

export function settle<A, E, R>(target: Op<A, E, R>): NoInfer<Op<Result<A, E>, never, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<Result<A, E>, never>> => {
    const sink = withSink(ctx);
    try {
      const result = await invoke(target, deps, sink.ctx);
      if (result.kind === 'ok') {
        return ok<Result<A, E>>({ kind: 'ok', value: result.value });
      }
      const record = sink.find(result.error);
      return ok(
        withLost<Result<A, E>>(
          { kind: 'failure', error: result.error },
          record?.kind === 'failure' ? record.errors : undefined,
        ),
      );
    } catch (thrown) {
      const record = sink.find(thrown);
      const signal = ctx?.signal;
      if ((signal?.aborted === true && thrown === signal.reason) || record?.kind === 'aborted') {
        return ok(withLost<Result<A, E>>({ kind: 'aborted', reason: thrown }, record?.errors));
      }
      return ok(withLost<Result<A, E>>({ kind: 'defect', defect: thrown }, record?.errors));
    } finally {
      sink.release();
    }
  };
}

export function asResult<A, E, R>(target: Op<A, E, R>): NoInfer<Op<Result<A, E>, never, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<Result<A, E>, never>> =>
    ok(await invoke(target, deps, ctx));
}
