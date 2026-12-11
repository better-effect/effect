import type { Clock } from '../ports.ts';

export type Invoke = (event: unknown) => Promise<unknown>;

export interface DrivePlan {
  readonly total: number;
  readonly warmup: number;
  readonly concurrency: number;
}

export interface DriveResult {
  readonly completed: number;
  readonly failures: number;
  readonly maxInFlight: number;
  readonly latenciesMs: readonly number[];
  readonly elapsedMs: number;
}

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

export async function runInvocations(
  invoke: Invoke,
  value: unknown,
  plan: DrivePlan,
  clock: Clock,
): Promise<DriveResult> {
  let inFlight = 0;
  let maxInFlight = 0;
  const start = async (): Promise<unknown> => invoke(value);
  const call = async (): Promise<boolean> => {
    inFlight += 1;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    const [settled] = await Promise.allSettled([start()]);
    inFlight -= 1;
    return settled.status === 'fulfilled';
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
