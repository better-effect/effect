import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import type { ResultFile, SlotRecord, StateError } from '@better-effect/zf-model';
import { heldOf, patchRun } from './finish-common.ts';
import type { FinishDeps } from './finish-types.ts';

export function finishingFrom(record: SlotRecord): SlotRecord {
  const { run, phase } = record;
  const stale = phase !== 'finishing' && typeof run?.pooledAt === 'string';
  return {
    ...record,
    phase: 'finishing',
    run: run !== null && stale ? { ...run, pooledAt: null } : run,
  };
}

export function enterPool(d: FinishDeps, slot: string, result: ResultFile): Op<void, StateError> {
  return op<{ errors: StateError }>('finish-enter-pool')(async (ctx) => {
    const run = heldOf(d, slot)?.run;
    if (d.pool === undefined || run === undefined || result.outcome === 'needs-input') return;
    if (typeof run.pooledAt === 'string') return;
    const pooledAt = isoOf(d.clock.now());
    await ctx.use(patchRun(d, slot, (held) => ({ ...held, pooledAt })));
    d.log.event({ slot, runId: run.runId, event: 'run-pooled', detail: { issue: run.issue } });
    d.pool.entered();
  });
}
