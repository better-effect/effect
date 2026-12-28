import { valueOp } from '@better-effect/zf-model';
import type { HeavyJobs } from '@better-effect/zf-ports';

export function fakeHeavyJobs(): HeavyJobs {
  return {
    adoptJobs: () => valueOp({ finished: 0, adopted: 0, stale: 0, ended: 0 }),
    execFor: () => () => valueOp({ code: 0, stdout: '', stderr: '' }),
    collect: () => valueOp(undefined),
    running: () => [],
    keepChildren: () => undefined,
    close: () => valueOp(undefined),
  };
}
