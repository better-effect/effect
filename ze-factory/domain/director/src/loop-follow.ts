import { slotOf } from '@better-effect/zf-state';
import type { FollowUp } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import type { SendOutcome } from '@better-effect/zf-sessions';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import type { Answered } from './steps.ts';

export function followOf(
  context: LoopContext,
  slot: string,
  answered: Answered,
): FollowUp | undefined {
  const run = slotOf(context.cell.get(), slot)?.run;
  if (answered.kind !== 'follow-up' || run === null || run === undefined) return undefined;
  return {
    kind: answered.cause.kind === 'inputs' ? 'inputs' : 'gate',
    runId: run.runId,
    round: answered.k,
    file: answered.path,
  };
}

export function keepFollow(
  log: Log,
  memory: LoopMemory,
  input: { readonly slot: string; readonly followUp: FollowUp; readonly outcome: SendOutcome },
): void {
  const { slot, followUp, outcome } = input;
  if (outcome.kind !== 'waiting') {
    memory.follows.delete(slot);
    return;
  }
  if (memory.follows.get(slot) !== followUp) {
    log.event({
      slot,
      runId: followUp.runId,
      event: 'follow-up-held',
      detail: { kind: followUp.kind, why: outcome.why },
    });
  }
  memory.follows.set(slot, followUp);
}

export function heldFollow(
  memory: LoopMemory,
  slot: string,
  runID: string | undefined,
): FollowUp | undefined {
  const held = memory.follows.get(slot);
  if (held === undefined || held.runId === runID) return held;
  memory.follows.delete(slot);
  return undefined;
}
