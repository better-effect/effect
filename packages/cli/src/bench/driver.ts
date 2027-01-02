import { ok, run } from '@better-effect/core';
import type { RunContext } from '@better-effect/core';

function reading(context: RunContext | undefined): number {
  return context?.clock?.monotonic?.() ?? context?.clock?.now() ?? performance.now();
}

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
  readonly latencies: readonly number[];
  readonly elapsed: number;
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
  context?: RunContext,
): Promise<DriveResult> {
  let inFlight = 0;
  let maxInFlight = 0;
  const start = async (): Promise<unknown> => invoke(value);
  const call = async (): Promise<boolean> => {
    inFlight += 1;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    const result = await run(async () => ok(await start()));
    inFlight -= 1;
    return result.kind === 'ok';
  };
  await pool(plan.warmup, plan.concurrency, async () => {
    await call();
  });
  const latencies: number[] = [];
  let failures = 0;
  const started = reading(context);
  await pool(plan.total, plan.concurrency, async () => {
    const begin = reading(context);
    if (await call()) latencies.push(reading(context) - begin);
    else failures += 1;
  });
  return {
    completed: latencies.length,
    failures,
    maxInFlight,
    latencies,
    elapsed: reading(context) - started,
  };
}
