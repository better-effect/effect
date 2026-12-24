import { map } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { BLOCKED_DIALOG_RUNNING, RUN_FILES, isoOf } from '@better-effect/zf-model';
import type { StateError, RunRecord, SlotRecord } from '@better-effect/zf-model';
import {
  endUsed,
  finishSlot,
  prepareClaimed,
  recordOf,
  sendFirst,
  sendFollow,
  startBeatOf,
} from './loop-finish.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { heldFollow } from './loop-follow.ts';
import { dropBeat } from './loop-memory.ts';
import { recoveredClaimed } from '@better-effect/zf-claims';
import { patchSlot } from '@better-effect/zf-state';
import { rowFor } from './loop-telemetry.ts';
import { STUCK_REASONS } from './watch.ts';
import { providerStep } from './holds.ts';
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
      context.steps.watchSlot({
        slot: record.slot,
        memory: before,
        telemetry: rowFor(memory.telemetry, record.agentId, now),
        now,
      }),
    );
    await task.use(onOutcome(context, memory, record, run, outcome));
    if (outcome.kind !== 'end') {
      await task.use(
        providerStep(context, memory, { slot: record, before, after: outcome.memory }),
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
    return gaveUp(context, memory, current, { run: current.run, why: end.why });
  }
  return undefined;
}

const RESULT_PHASES: readonly string[] = Object.freeze(['running', 'finishing']);

function gaveUp(
  context: LoopContext,
  memory: LoopMemory,
  current: SlotRecord,
  given: { readonly run: RunRecord; readonly why: string },
): Step {
  return op<{ errors: StateError }>('slot-beat-gave-up')(async (task) => {
    const { run, why } = given;
    const open = run.outcome === null && RESULT_PHASES.includes(current.phase);
    const written =
      open && (await task.use(context.deps.files.runs.exists(run.runDir, RUN_FILES.result)));
    if (written) {
      context.deps.log.event({
        slot: current.slot,
        runId: run.runId,
        event: 'result-kept',
        detail: { cause: why },
      });
      dropBeat(memory, current.slot);
    }
    await task.use(
      finishSlot(
        context,
        memory,
        current.slot,
        written ? { from: 'result' } : { from: 'release', outcome: 'failed', cause: why },
      ),
    );
  });
}

const BEAT_PHASES: readonly string[] = Object.freeze(['claimed', 'ordered', 'launched', 'running']);

function ensureBeat(context: LoopContext, memory: LoopMemory, current: SlotRecord): Step {
  return op<{ errors: StateError }>('slot-ensure-beat')(async (task) => {
    const run = current.run;
    if (run === null) return;
    if (run.claimCommentId === null || !BEAT_PHASES.includes(current.phase)) return;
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
    const current = recordOf(context, record.slot) ?? record;
    await task.use(ensureBeat(context, memory, current));
    const step = endedEarly(context, memory, current) ?? stepOf(context, memory, current);
    if (step !== undefined) await task.use(step);
  });
}
