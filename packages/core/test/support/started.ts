// Starts an op under a manual clock and a controller, and lets the test watch it.
// Test code only; frozen once committed.
import type { Result } from '../../../kernel/src/result.ts';
import type { Op } from '../../../kernel/src/types.ts';
import { early, flush, settledPlain } from '../../../kernel/test/support/ops.ts';
import { manualClock } from '../../../kernel/test/support/manual-clock.ts';
import type { ManualClock } from '../../../kernel/test/support/manual-clock.ts';

export interface Started<A, E> {
  readonly pending: Promise<Result<A, E>>;
  readonly clock: ManualClock;
  readonly controller: AbortController;
  /** True once the settled outcome has been produced. */
  isDone(): boolean;
}

/** Watches whether a promise has settled yet, without changing how it settles. */
export function watch<T>(pending: Promise<T>): { readonly isDone: () => boolean } {
  let done = false;
  void pending.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  return { isDone: () => done };
}

/** Settles `target` in the background and returns once its first synchronous start-up has run. */
export async function start<A, E>(
  target: Op<A, E>,
  controller: AbortController = new AbortController(),
  clock: ManualClock = manualClock(),
): Promise<Started<A, E>> {
  const pending = early(settledPlain(target, { signal: controller.signal, clock }));
  const watcher = watch(pending);
  await flush();
  return { pending, clock, controller, isDone: watcher.isDone };
}
