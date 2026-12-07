import { ok, run, scope, unreachable } from '@better-effect/core';
import type { Op, Scope } from '@better-effect/core';

export const CANCELLATION_NOT_STARTED = 'wire: the cancellation scope did not start at once';

export interface Cancellation {
  readonly signal: AbortSignal;
  readonly cancel: (reason: unknown) => void;
  readonly ended: Promise<unknown>;
}

interface Handle {
  signal?: AbortSignal;
  cancel?: (reason: unknown) => void;
}

function holder(handle: Handle): Op<undefined> {
  return async (_deps, ctx) =>
    new Promise((resolve) => {
      if (ctx?.signal === undefined) return;
      handle.signal = ctx.signal;
      ctx.signal.addEventListener('abort', () => {
        resolve(ok(undefined));
      });
    });
}

export function cancellation(): Cancellation {
  const handle: Handle = {};
  const body = async (racers: Scope<never, object>): Promise<undefined> => {
    const task = racers.spawn(holder(handle));
    handle.cancel = (reason) => {
      task.abort(reason);
    };
    await task.done;
    return undefined;
  };
  const ended = run(scope(body, { onExit: 'join' }));
  const { signal, cancel } = handle;
  if (signal === undefined || cancel === undefined) return unreachable(CANCELLATION_NOT_STARTED);
  return { signal, cancel, ended };
}
