import { NamedError } from '../../../kernel/src/named-error.ts';
import type { Result } from '../../../kernel/src/result.ts';
import type { Op, RunContext } from '../../../kernel/src/types.ts';
import { abortController } from '../../../kernel/test/support/abort-controller.ts';
import { early, flush, settledPlain } from '../../../kernel/test/support/ops.ts';

export class NotFound extends NamedError('NotFound')<{ resource: string }> {}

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

export function stackOf(value: unknown): string {
  return value instanceof Error && typeof value.stack === 'string' ? value.stack : '';
}
