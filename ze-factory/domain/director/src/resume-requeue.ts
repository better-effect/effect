import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isGateFaultCause } from '@better-effect/zf-model';
import type { RunRecord, SlotRecord } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import { ENDING_FILE, endingTimeOf } from './finish-close-ending.ts';
import type { LoopContext } from './loop-context.ts';
import { RESUME_DEADLINE_MS } from './stop-resume.ts';

export const KILLED_WINDOW_MS = RESUME_DEADLINE_MS + 5_000;
const PREPARE_PREFIX = 'prepare-failed';

function isOpenFailure(slot: SlotRecord, run: RunRecord): boolean {
  const { released, tracePosted } = run.finish;
  if (released || tracePosted || run.claimCommentId === null) return false;
  return slot.role === 'worker' && slot.phase === 'finishing' && run.outcome === 'failed';
}

function killedPhase(slot: SlotRecord, run: RunRecord): 'claimed' | 'finishing' | undefined {
  if (!isOpenFailure(slot, run)) return undefined;
  const cause = run.cause ?? '';
  if (cause.startsWith(PREPARE_PREFIX) && run.promptSentAt === null) return 'claimed';
  return isGateFaultCause(cause) ? 'finishing' : undefined;
}

function requeueSlot(context: LoopContext, slot: SlotRecord, stoppedAt: number): Op<void> {
  return op('requeue-slot')(async (task) => {
    const { run } = slot;
    const phase = run === null ? undefined : killedPhase(slot, run);
    if (run === null || phase === undefined) return;
    const { cell, deps } = context;
    const read = await task.use(settle(deps.files.runs.read(run.runDir, ENDING_FILE)));
    const at = read.kind === 'ok' ? endingTimeOf(read.value, run.runId) : undefined;
    if (at === undefined || at < stoppedAt - KILLED_WINDOW_MS) return;
    const patched = await task.use(
      settle(
        patchSlot(cell, slot.slot, (record) =>
          record.run?.runId === run.runId
            ? {
                ...record,
                phase,
                run: { ...record.run, outcome: null, cause: null, releaseReason: null },
              }
            : record,
        ),
      ),
    );
    if (patched.kind !== 'ok') return;
    deps.log.event({
      slot: slot.slot,
      runId: run.runId,
      event: 'run-requeued',
      detail: { cause: run.cause, phase, beforeStopMs: stoppedAt - at },
    });
  });
}

export function requeueKilled(context: LoopContext, stoppedAt: number): Op<void> {
  return op('requeue-killed')(async (task) => {
    for (const slot of context.cell.get().slots) {
      await task.use(requeueSlot(context, slot, stoppedAt));
    }
  });
}
