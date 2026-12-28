import type { BreakerConfig } from './director-config.ts';

const WORKERS_PER_STEP = 4;

export function environmentCountOf(
  failures: BreakerConfig['environmentFailures'],
  workers: number,
): number {
  if (
    failures.scaleWithWorkers !== true ||
    !Number.isFinite(workers) ||
    workers <= WORKERS_PER_STEP
  ) {
    return failures.count;
  }
  return failures.count * Math.ceil(workers / WORKERS_PER_STEP);
}
