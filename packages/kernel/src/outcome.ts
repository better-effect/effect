// outcome: settle classifies how an op ended (ok, failure, defect, aborted); asResult folds only the typed ending into a Result.
import { isAborted } from './internal/context.ts';
import { withSink } from './internal/ending.ts';
import type { EndingRecord } from './internal/ending.ts';
import { invoke } from './internal/invoke.ts';
import { ok } from './result.ts';
import type { OpResult, Result } from './result.ts';
import type { Op, RunContext } from './types.ts';

function withLost<T extends object>(ending: T, lost: readonly unknown[] | undefined): T {
  return lost === undefined || lost.length === 0 ? ending : { ...ending, errors: lost };
}

// A thrown ending is the caller's abort (or a recorded abort) or else a defect; the record supplies the lost endings.
function thrownResult<A, E>(
  thrown: unknown,
  record: EndingRecord | undefined,
  signal: AbortSignal | undefined,
): Result<A, E> {
  const ending: Result<A, E> =
    (isAborted(signal) && thrown === signal?.reason) || record?.kind === 'aborted'
      ? { kind: 'aborted', reason: thrown }
      : { kind: 'defect', defect: thrown };
  return withLost(ending, record?.errors);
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
      return ok(thrownResult<A, E>(thrown, sink.find(thrown), ctx?.signal));
    } finally {
      sink.release();
    }
  };
}

export function asResult<A, E, R>(target: Op<A, E, R>): NoInfer<Op<Result<A, E>, never, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<Result<A, E>, never>> =>
    ok(await invoke(target, deps, ctx));
}
