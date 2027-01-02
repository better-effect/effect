import { run, scope } from '@better-effect/core';
import type { Op, Result, RunContext, Scope, Task } from '@better-effect/core';
import { assert } from '@rstest/core';

export interface ScopedCall<A, E> {
  readonly done: Promise<Result<A, E>>;
  abort: (reason: unknown) => void;
}

export function start<A, E>(target: Op<A, E>, ctx?: RunContext): ScopedCall<A, E> {
  let task: Task<A, E> | undefined;
  const body = async (handle: Scope<E, object>): Promise<Result<A, E>> => {
    task = handle.spawn(target);
    return await task.done;
  };
  const settled = async (): Promise<Result<A, E>> => {
    const outcome = await run(scope(body, { onExit: 'join' }), {}, ctx);
    return outcome.kind === 'ok' ? outcome.value : outcome;
  };
  const done = settled();
  return {
    done,
    abort: (reason) => {
      assert(task !== undefined, 'the scoped call has not started');
      task.abort(reason);
    },
  };
}
