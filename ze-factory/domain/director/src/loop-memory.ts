import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { LoopMemory, WiringContext } from './loop-context.ts';
import { RUN_FILES } from '@better-effect/zf-model/internal/constants.ts';
import { KILL_GRACE_MS } from '@better-effect/zf-model/internal/model.ts';
import type { FinishDeps, FinishRequest, FinishResult } from './finish-types.ts';
import { finishRun } from './finish.ts';
import type {
  BeatEnd,
  BeatHandle,
  Claimed,
} from '@better-effect/zf-claims/internal/claim-types.ts';
import type { FinishInput, FinishOutcome, RunControls } from './steps.ts';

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

export function noteFinished(
  memory: LoopMemory,
  slot: string,
  result: Extract<FinishResult, { kind: 'finished' }>,
): void {
  memory.ledger.push(result.summary);
  memory.clearProof.set(slot, result.clearProof);
  memory.clearTranscript.set(slot, `${result.runDir}/${RUN_FILES.transcript}`);
  if (result.fatal !== undefined) memory.fatal = result.fatal;
  dropBeat(memory, slot);
}

export function quiesced<A, E>(
  memory: LoopMemory,
  input: { readonly slot: string; readonly work: Op<A, E>; readonly say: (event: string) => void },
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

export function requestOf(input: FinishInput): FinishRequest {
  const { slot, keepWorktree, stopping } = input;
  const cause = input.cause;
  switch (cause.kind) {
    case 'failed':
      return {
        slot,
        from: 'release',
        outcome: cause.outcome === 'ownership-lost' ? 'ownership-lost' : 'failed',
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
