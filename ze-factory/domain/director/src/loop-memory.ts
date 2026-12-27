import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { EventName, Outcome, StateError } from '@better-effect/zf-model';
import type { LoopMemory, WiringContext } from './loop-context.ts';
import { RUN_FILES, KILL_GRACE_MS, runIDOfFolder } from '@better-effect/zf-model';
import type { FinishDeps, FinishRequest, FinishResult } from './finish-types.ts';
import { finishRun } from './finish.ts';
import type { BeatEnd, BeatHandle, Claimed } from '@better-effect/zf-claims';
import type { FinishInput, FinishOutcome, RunControls, RunSummary } from './steps.ts';

export type BeatStarter = (claimed: Claimed, onEnd: (end: BeatEnd) => void) => BeatHandle;

export function runControlsOf(memory: LoopMemory): RunControls {
  return {
    abortOf: (slot) => memory.tasks.get(slot),
    beatOf: (slot) => memory.beats.get(slot),
  };
}

export function startBeatFor(memory: LoopMemory, start: BeatStarter, claimed: Claimed): void {
  memory.beats.get(claimed.slot)?.stop();
  memory.ended.delete(claimed.slot);
  memory.beats.set(
    claimed.slot,
    start(claimed, (end) => {
      memory.ended.set(claimed.slot, end);
      if (end.kind === 'ownership-lost') memory.tasks.get(claimed.slot)?.abort(end.why);
    }),
  );
}

export function dropBeat(memory: LoopMemory, slot: string): void {
  memory.beats.get(slot)?.stop();
  memory.beats.delete(slot);
  memory.ended.delete(slot);
}

export const LEDGER_MAX = 500;

export function pushLedger(memory: LoopMemory, summary: RunSummary): void {
  memory.ledgerCounts.set(summary.outcome, (memory.ledgerCounts.get(summary.outcome) ?? 0) + 1);
  memory.ledger.push(summary);
  if (memory.ledger.length > LEDGER_MAX) memory.ledger.splice(0, memory.ledger.length - LEDGER_MAX);
}

function forgetRun(memory: LoopMemory, slot: string, runDir: string): void {
  const runID = runIDOfFolder(runDir);
  if (runID !== undefined) {
    memory.defects.delete(runID);
    memory.watch.delete(runID);
  }
  memory.defected.delete(slot);
  for (const key of memory.releaseSaid) {
    if (key.startsWith(`${slot}:`)) memory.releaseSaid.delete(key);
  }
}

export function noteFinished(
  memory: LoopMemory,
  slot: string,
  result: Extract<FinishResult, { kind: 'finished' }>,
): void {
  pushLedger(memory, result.summary);
  forgetRun(memory, slot, result.runDir);
  memory.endTranscript.set(slot, `${result.runDir}/${RUN_FILES.transcript}`);
  if (result.fatal !== undefined) memory.fatal = result.fatal;
  dropBeat(memory, slot);
}

export function quiesced<A, E>(
  memory: LoopMemory,
  input: {
    readonly slot: string;
    readonly work: Op<A, E>;
    readonly say: (event: EventName) => void;
  },
): Op<A, E> {
  return op<{ errors: E }>('quiesce')(async (ctx) => {
    const task = memory.tasks.get(input.slot);
    if (task !== undefined) {
      task.abort('quiesce');
      const waited = await ctx.use(
        settle(
          timeout(
            op('quiesce-wait')(async () => task.done),
            KILL_GRACE_MS,
          ),
        ),
      );
      if (waited.kind !== 'ok') input.say('quiesce-late');
    }
    return ctx.use(input.work);
  });
}

function requestOutcomeOf(outcome: Outcome | undefined): NonNullable<FinishRequest['outcome']> {
  return outcome === 'ownership-lost' || outcome === 'stopped' ? outcome : 'failed';
}

export function requestOf(input: FinishInput): FinishRequest {
  const { slot, keepWorktree, stopping } = input;
  const cause = input.cause;
  switch (cause.kind) {
    case 'failed':
      return {
        slot,
        from: 'release',
        outcome: requestOutcomeOf(cause.outcome),
        cause: cause.cause,
        keepWorktree,
        stopping,
      };
    case 'ownership-lost':
      return {
        slot,
        from: 'release',
        outcome: 'ownership-lost',
        cause: 'ownership-lost',
        keepWorktree,
        stopping,
      };
    case 'turn-ended':
      return { slot, from: 'result', keepWorktree, stopping };
    case 'resume':
      return { slot, from: input.from, cause: 'resume', keepWorktree, stopping };
    default:
      return cause satisfies never;
  }
}

export function outcomeOf(result: FinishResult): FinishOutcome {
  return {
    kind: result.kind === 'finished' || result.kind === 'continued' ? 'freed' : 'retry-later',
    summary: result.kind === 'finished' || result.kind === 'continued' ? result.summary : undefined,
  };
}

export function stopFinishOf(
  c: WiringContext,
  deps: FinishDeps,
): (input: FinishInput) => Op<FinishOutcome, StateError> {
  return (input) =>
    quiesced(c.memory, {
      slot: input.slot,
      say: (event) => {
        c.deps.log.event({ slot: input.slot, event });
      },
      work: op<{ errors: StateError }>('stop-finish')(async (ctx) => {
        const result = await ctx.use(finishRun(deps, requestOf(input)));
        if (result.kind === 'finished') noteFinished(c.memory, input.slot, result);
        return outcomeOf(result);
      }),
    });
}
