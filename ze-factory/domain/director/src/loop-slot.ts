import { map } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { BLOCKED_DIALOG_RUNNING, RUN_FILES, isoOf } from '@better-effect/zf-model';
import type { StateError, RunRecord, SlotRecord } from '@better-effect/zf-model';
import {
  endUsed,
  finishSlot,
  prepareClaimed,
  sendFirst,
  sendFollow,
  startBeatOf,
} from './loop-finish.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { noteResultWait, timedStep } from './loop-meter.ts';
import { heldFollow } from './loop-follow.ts';
import { finishBeats, recoveredClaimed } from '@better-effect/zf-claims';
import { patchSlot, slotOf } from '@better-effect/zf-state';
import { rowFor } from './loop-telemetry.ts';
import { STUCK_REASONS, memoryOf, runViewOf } from './watch.ts';
import { providerStep, vendorAnswered } from './holds.ts';
import { goodTurn, waitKindOf } from './vendor-faults.ts';
import type { WatchMemory, StuckReason } from './watch.ts';
import type { WatchOutcome } from './steps.ts';

type Step = Op<void, StateError>;

const NOT_STUCK: readonly string[] = Object.freeze([
  'session-lost',
  'no-result',
  'run-folder-unreadable',
]);

function stuckOf(cause: string): StuckReason | undefined {
  return STUCK_REASONS.find((reason) => reason === cause && !NOT_STUCK.includes(cause));
}

function isoNoMs(time: number): string {
  return isoOf(time).replace(/\.\d{3}Z$/u, 'Z');
}

function patchRun(
  context: LoopContext,
  slot: string,
  change: (run: RunRecord) => RunRecord,
): Op<unknown, StateError> {
  return patchSlot(context.cell, slot, (record) =>
    record.run === null ? record : { ...record, run: change(record.run) },
  );
}

function remember(memory: LoopMemory, run: RunRecord, watch: WatchMemory): void {
  memory.watch.set(run.runId, watch);
}

function keepErrorTime(
  context: LoopContext,
  slot: string,
  run: RunRecord,
  watch: WatchMemory,
): Step {
  return op<{ errors: StateError }>('slot-keep-error-time')(async (task) => {
    const since = waitKindOf(watch) === 'session' ? watch.providerSince : undefined;
    const lastWorkingAt = since === undefined ? null : isoOf(since);
    if (lastWorkingAt === run.lastWorkingAt) return;
    await task.use(patchRun(context, slot, (held) => ({ ...held, lastWorkingAt })));
  });
}

function onOutcome(
  context: LoopContext,
  memory: LoopMemory,
  record: SlotRecord,
  run: RunRecord,
  outcome: WatchOutcome,
): Step {
  return op<{ errors: StateError }>('slot-watch-outcome')(async (task) => {
    const slot = record.slot;
    switch (outcome.kind) {
      case 'keep':
        remember(memory, run, outcome.memory);
        if (outcome.lastActivityAt !== Date.parse(run.lastActivityAt ?? '')) {
          await task.use(
            patchRun(context, slot, (held) => ({
              ...held,
              lastActivityAt: isoNoMs(outcome.lastActivityAt),
            })),
          );
        }
        return;
      case 'nudge':
        remember(memory, run, outcome.memory);
        await task.use(patchRun(context, slot, (held) => ({ ...held, nudges: outcome.count })));
        await task.use(
          sendFollow(context, memory, slot, {
            kind: 'nudge',
            runId: run.runId,
            nudge: outcome.count,
            resultFile: `${run.runDir}/${RUN_FILES.result}`,
          }),
        );
        return;
      case 'blocked': {
        remember(memory, run, outcome.memory);
        const dialog = await task.use(context.steps.answerDialog({ slot }));
        if (dialog.kind === 'failed') {
          await task.use(
            finishSlot(context, memory, slot, {
              from: 'release',
              outcome: 'failed',
              cause: BLOCKED_DIALOG_RUNNING,
            }),
          );
        }
        return;
      }
      case 'turn-ended':
        remember(memory, run, outcome.memory);
        await task.use(noteResultWait(context, memory, slot, run));
        await task.use(finishSlot(context, memory, slot, { from: 'result' }));
        return;
      case 'end': {
        const stuck = stuckOf(outcome.cause);
        await task.use(
          finishSlot(context, memory, slot, {
            from: 'release',
            outcome: 'failed',
            cause: outcome.cause,
            ...(stuck === undefined ? {} : { stuck }),
          }),
        );
        return;
      }
      default:
        return outcome satisfies never;
    }
  });
}

function watchRun(context: LoopContext, memory: LoopMemory, record: SlotRecord): Step {
  return op<{ errors: StateError }>('slot-watch')(async (task) => {
    const run = record.run;
    if (run === null) return;
    const now = context.deps.clock.now();
    const before = memory.watch.get(run.runId);
    const outcome = await task.use(
      timedStep(
        memory,
        record.slot,
        'watch',
        context.steps.watchSlot({
          slot: record.slot,
          memory: before,
          telemetry: rowFor(memory.telemetry, record.agentId, now),
          now,
          finishWaits: memory.finishRetry.has(record.slot),
        }),
      ),
    );
    if (goodTurn(before, outcome)) await task.use(vendorAnswered(context, memory, record));
    if (outcome.kind !== 'end') {
      await task.use(keepErrorTime(context, record.slot, run, outcome.memory));
    }
    await task.use(onOutcome(context, memory, record, run, outcome));
    if (outcome.kind !== 'end') {
      await task.use(
        providerStep(context, memory, {
          slot: record,
          before: before ?? memoryOf(runViewOf(run), now),
          after: outcome.memory,
        }),
      );
    }
  });
}

function resume(
  context: LoopContext,
  memory: LoopMemory,
  record: SlotRecord,
  run: RunRecord,
): Step {
  const outcome =
    run.outcome === 'failed' || run.outcome === 'ownership-lost' || run.outcome === 'stopped'
      ? run.outcome
      : undefined;
  return finishSlot(context, memory, record.slot, {
    from: run.outcome === null ? 'result' : 'release',
    cause: 'resume',
    ...(outcome === undefined ? {} : { outcome }),
  });
}

function endedEarly(
  context: LoopContext,
  memory: LoopMemory,
  current: SlotRecord,
): Step | undefined {
  const slot = current.slot;
  const defect = memory.defected.get(slot);
  if (defect !== undefined && current.run !== null) {
    memory.defected.delete(slot);
    return finishSlot(context, memory, slot, {
      from: 'release',
      outcome: 'failed',
      cause: `defect: ${defect}`,
    });
  }
  const end = memory.ended.get(slot);
  if (current.run !== null && end?.kind === 'ownership-lost') {
    return finishSlot(context, memory, slot, { from: 'release', outcome: 'ownership-lost' });
  }
  if (current.run !== null && end?.kind === 'ownership-unknown') {
    return finishSlot(context, memory, slot, {
      from: 'release',
      outcome: 'failed',
      cause: end.why,
    });
  }
  return undefined;
}

const BEAT_PHASES: readonly string[] = Object.freeze(['claimed', 'ordered', 'launched', 'running']);

function wantsBeat(current: SlotRecord, run: RunRecord): boolean {
  if (run.claimCommentId === null) return false;
  return BEAT_PHASES.includes(current.phase) || (current.phase === 'finishing' && finishBeats(run));
}

function ensureBeat(context: LoopContext, memory: LoopMemory, current: SlotRecord): Step {
  return op<{ errors: StateError }>('slot-ensure-beat')(async (task) => {
    const run = current.run;
    if (run === null || !wantsBeat(current, run)) return;
    if (memory.beats.has(current.slot)) return;
    startBeatOf(context, memory, recoveredClaimed(current, run));
    const beat = memory.beats.get(current.slot);
    if (beat !== undefined) await task.use(settle(beat.beatNow()));
  });
}

function freeStep(context: LoopContext, memory: LoopMemory, current: SlotRecord): Step {
  return current.session.state === 'not-started'
    ? map(context.steps.retryStart({ slot: current.slot, coreId: memory.coreID }), () => undefined)
    : endUsed(context, memory, current.slot);
}

function runningStep(context: LoopContext, memory: LoopMemory, current: SlotRecord): Step {
  const held = heldFollow(memory, current.slot, current.run?.runId);
  return held === undefined
    ? watchRun(context, memory, current)
    : sendFollow(context, memory, current.slot, held);
}

function stepOf(context: LoopContext, memory: LoopMemory, current: SlotRecord): Step | undefined {
  const run = current.run;
  switch (current.phase) {
    case 'free':
      return freeStep(context, memory, current);
    case 'claimed':
      return run === null
        ? undefined
        : prepareClaimed(context, memory, recoveredClaimed(current, run));
    case 'ordered':
    case 'launched':
      return sendFirst(context, memory, current.slot);
    case 'running':
      return runningStep(context, memory, current);
    case 'finishing':
      return run === null ? undefined : resume(context, memory, current, run);
    default:
      return current.phase satisfies never;
  }
}

export function slotTask(record: SlotRecord, memory: LoopMemory, context: LoopContext): Step {
  return op<{ errors: StateError }>('slot-task')(async (task) => {
    const current = slotOf(context.cell.get(), record.slot) ?? record;
    await task.use(ensureBeat(context, memory, current));
    const step = endedEarly(context, memory, current) ?? stepOf(context, memory, current);
    if (step !== undefined) await task.use(step);
  });
}
