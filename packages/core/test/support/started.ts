import type { Result } from '../../../kernel/src/result.ts';
import { run } from '../../../kernel/src/run.ts';
import type { Op, RunContext } from '../../../kernel/src/types.ts';
import { abortController } from '../../../kernel/test/support/abort-controller.ts';
import { early, flush, flushAll, settledPlain } from '../../../kernel/test/support/ops.ts';
import { manualClock } from '../../../kernel/test/support/manual-clock.ts';
import type { ManualClock } from '../../../kernel/test/support/manual-clock.ts';
import { settledProbe } from '../../../kernel/test/support/unhandled.ts';

export interface Started<A, E> {
  readonly pending: Promise<Result<A, E>>;
  readonly clock: ManualClock;
  readonly controller: AbortController;
  isDone: () => boolean;
}

export interface StartedRun<A, E> {
  readonly pending: Promise<Result<A, E>>;
  readonly probe: { readonly isDone: () => boolean };
}

export { settledProbe as watch };

export async function start<A, E>(
  target: Op<A, E>,
  controller: AbortController = abortController(),
  clock: ManualClock = manualClock(),
): Promise<Started<A, E>> {
  const pending = early(settledPlain(target, { signal: controller.signal, clock }));
  const watcher = settledProbe(pending);
  await flush();
  return { pending, clock, controller, isDone: watcher.isDone };
}

export async function started<A, E>(target: Op<A, E>, ctx?: RunContext): Promise<StartedRun<A, E>> {
  const pending = early(run(target, {}, ctx));
  await flushAll();
  return { pending, probe: settledProbe(pending) };
}
