import type { Result } from '../../src/result.ts';
import type { Op, RunContext } from '../../src/types.ts';
import { abortController } from './abort-controller.ts';
import { early, flush, settledPlain } from './ops.ts';

export async function settleThenAbort<A, E>(
  target: Op<A, E>,
  controller: AbortController,
  abort: () => void,
  extra?: RunContext,
): Promise<Result<A, E>> {
  const pending = early(settledPlain(target, { ...extra, signal: controller.signal }));
  await flush();
  abort();
  return pending;
}

export async function settleAborted<A, E>(
  target: Op<A, E>,
  reason: unknown,
  extra?: RunContext,
): Promise<Result<A, E>> {
  const controller = abortController();
  return await settleThenAbort(
    target,
    controller,
    () => {
      controller.abort(reason);
    },
    extra,
  );
}
