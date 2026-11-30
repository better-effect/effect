import type { Clock } from '../ports.ts';

/** Calls the entry once with an event. */
export type Invoke = (event: unknown) => Promise<unknown>;

/** How many invocations to make and how. */
export interface DrivePlan {
  /** Measured invocations. */
  readonly total: number;
  /** Invocations before measuring starts (not counted, not timed). */
  readonly warmup: number;
  /** Maximum invocations in flight at once. */
  readonly concurrency: number;
}

/** What one drive measured. */
export interface DriveResult {
  /** Measured invocations that resolved. */
  readonly completed: number;
  /** Measured invocations that rejected. */
  readonly failures: number;
  /** Highest number of invocations in flight at any moment (warm-up included). */
  readonly maxInFlight: number;
  /** Latency of each completed measured invocation, in milliseconds. */
  readonly latenciesMs: readonly number[];
  /** Wall time of the measured part, in milliseconds. */
  readonly elapsedMs: number;
}

/** Runs `count` tasks with at most `limit` in flight; every task settles before the pool resolves. */
async function pool(
  count: number,
  limit: number,
  task: (index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < count) {
      const index = next;
      next += 1;
      await task(index);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, count)) }, worker));
}

/** Drives `invoke` with the same event: warm-up first, then `total` measured calls with at most `concurrency` in flight; a rejection is counted, never thrown. */
export async function runInvocations(
  invoke: Invoke,
  event: unknown,
  plan: DrivePlan,
  clock: Clock,
): Promise<DriveResult> {
  let inFlight = 0;
  let maxInFlight = 0;
  const call = async (): Promise<boolean> => {
    inFlight += 1;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    try {
      await invoke(event);
      return true;
    } catch {
      return false;
    } finally {
      inFlight -= 1;
    }
  };
  await pool(plan.warmup, plan.concurrency, async () => {
    await call();
  });
  const latenciesMs: number[] = [];
  let failures = 0;
  const started = clock.nowMs();
  await pool(plan.total, plan.concurrency, async () => {
    const begin = clock.nowMs();
    if (await call()) latenciesMs.push(clock.nowMs() - begin);
    else failures += 1;
  });
  return {
    completed: latenciesMs.length,
    failures,
    maxInFlight,
    latenciesMs,
    elapsedMs: clock.nowMs() - started,
  };
}
