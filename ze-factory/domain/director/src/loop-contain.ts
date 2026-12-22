import { op, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { RUN_FILES, endedText, isoOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { dropBeat } from './loop-memory.ts';

const DEFECT_CAUSE = 100;

export function problemOf(result: Result<unknown, StateError>): string | undefined {
  switch (result.kind) {
    case 'ok':
    case 'aborted':
      return undefined;
    case 'failure':
      return result.error.message;
    case 'defect':
      return String(result.defect);
    default:
      return result satisfies never;
  }
}

function abandonRun(context: LoopContext, memory: LoopMemory, key: string): Op<void, StateError> {
  return op<{ errors: StateError }>('slot-abandon')(async (task) => {
    const run = context.cell.get().slots.find((slot) => slot.slot === key)?.run;
    if (run === null || run === undefined) return;
    await task.use(
      patchSlot(context.cell, key, (record) => ({
        ...record,
        run: null,
        phase: 'free',
        session: { ...record.session, state: 'needs-person' },
      })),
    );
    const text = endedText(run.runId, isoOf(context.deps.clock.now()));
    await task.use(settle(context.deps.files.runs.write(run.runDir, RUN_FILES.ended, text)));
    dropBeat(memory, key);
    memory.defects.delete(run.runId);
    memory.defected.delete(key);
    const issue = String(run.issue);
    context.deps.log.warn(
      `${key}: the run of #${issue} failed twice inside the runner. The slot waits for a person. The claim of #${issue} stays live until ${run.leaseUntil}.`,
    );
    context.deps.log.event({ slot: key, runId: run.runId, event: 'slot-abandoned' });
  });
}

export function stateBroken(context: LoopContext): Op<boolean> {
  return op('slot-probe-state')(async (task) => {
    const probe = await task.use(settle(context.cell.update((state) => ({ ...state }))));
    return probe.kind !== 'ok';
  });
}

function isRepeat(memory: LoopMemory, key: string, runID: string, problem: string): boolean {
  const seen = memory.defects.get(runID) ?? 0;
  memory.defects.set(runID, seen + 1);
  if (seen === 0) memory.defected.set(key, problem.slice(0, DEFECT_CAUSE));
  return seen > 0;
}

function abandoned(
  key: string,
  problem: string,
  memory: LoopMemory,
  context: LoopContext,
): Op<void> {
  return op('slot-abandoned')(async (task) => {
    const ended = await task.use(settle(abandonRun(context, memory, key)));
    if (ended.kind !== 'ok') memory.fault = `${key}: ${problem}`;
  });
}

export function contain(
  key: string,
  problem: string,
  memory: LoopMemory,
  context: LoopContext,
): Op<void> {
  return op('slot-contain')(async (task) => {
    const run = context.cell.get().slots.find((slot) => slot.slot === key)?.run;
    const runID = run?.runId ?? key;
    const detail = { defect: problem };
    context.deps.log.event({ slot: key, runId: runID, event: 'slot-defect', detail });
    if (await task.use(stateBroken(context))) {
      memory.fault = `${key}: ${problem}`;
      return;
    }
    if (run === null || run === undefined || !isRepeat(memory, key, runID, problem)) return;
    await task.use(abandoned(key, problem, memory, context));
  });
}
