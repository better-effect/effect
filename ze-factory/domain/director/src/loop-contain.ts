import { op, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { RUN_FILES, endedText, holdPolicyOf, isoOf } from '@better-effect/zf-model';
import type { HoldScope, StateError } from '@better-effect/zf-model';
import { holdsOf, parkSlot, patchSlot } from '@better-effect/zf-state';
import { holdEvent } from './hold-report.ts';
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

function abandonRun(
  context: LoopContext,
  memory: LoopMemory,
  key: string,
  problem: string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('slot-abandon')(async (task) => {
    const run = context.cell.get().slots.find((slot) => slot.slot === key)?.run;
    if (run === null || run === undefined) return;
    await task.use(
      patchSlot(context.cell, key, (record) => ({ ...record, run: null, phase: 'free' })),
    );
    const scope: HoldScope = `slot:${key}`;
    const evidence = problem.slice(0, DEFECT_CAUSE);
    await task.use(
      parkSlot(context.cell, {
        slot: key,
        cause: 'run-defect',
        evidence,
        now: context.deps.clock.now(),
        policy: holdPolicyOf(context.plan.config.breakers, scope, 'run-defect'),
      }),
    );
    const parked = holdsOf(context.cell.get()).find(
      (each) => each.scope === scope && each.cause === 'run-defect',
    );
    if (parked !== undefined) holdEvent(context.deps.log, 'slot-parked', parked);
    const text = endedText(run.runId, isoOf(context.deps.clock.now()));
    await task.use(settle(context.deps.files.runs.write(run.runDir, RUN_FILES.ended, text)));
    dropBeat(memory, key);
    memory.defects.delete(run.runId);
    memory.defected.delete(key);
    const issue = String(run.issue);
    context.deps.log.warn(
      `${key}: the run of #${issue} failed twice inside the runner. The slot rests until ${parked?.nextProbeAt ?? 'its wait ends'}. The claim of #${issue} stays live until ${run.leaseUntil}.`,
    );
    context.deps.log.event({ slot: key, runId: run.runId, event: 'slot-abandoned' });
  });
}

export function stateBroken(context: LoopContext): boolean {
  return context.cell.health().kind !== 'ok';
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
    const ended = await task.use(settle(abandonRun(context, memory, key, problem)));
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
    if (stateBroken(context)) {
      memory.fault = `${key}: ${problem}`;
      return;
    }
    if (run === null || run === undefined || !isRepeat(memory, key, runID, problem)) return;
    await task.use(abandoned(key, problem, memory, context));
  });
}
