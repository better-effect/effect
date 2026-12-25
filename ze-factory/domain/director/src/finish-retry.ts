import { isoOf } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import type { LoopMemory } from './loop-context.ts';
import type { FinishResult } from './finish-types.ts';

const FIRST_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 300_000;

export function noteFinishWait(
  memory: LoopMemory,
  slot: string,
  now: number,
  until?: number,
): void {
  const before = memory.finishRetry.get(slot);
  const grown = until === undefined ? 2 : 1;
  const wait =
    before === undefined ? FIRST_WAIT_MS : Math.min(before.wait * grown, LONGEST_WAIT_MS);
  memory.finishRetry.set(slot, { at: Math.max(now + wait, until ?? 0), wait });
}

export function clearFinishWait(memory: LoopMemory, slot: string): void {
  memory.finishRetry.delete(slot);
}

export function finishWaitOver(memory: LoopMemory, slot: string, now: number): boolean {
  const held = memory.finishRetry.get(slot);
  return held === undefined || now >= held.at;
}

function forgetSaid(memory: LoopMemory, slot: string): void {
  for (const key of memory.releaseSaid) {
    if (key.startsWith(`${slot}:`)) memory.releaseSaid.delete(key);
  }
}

function waited(
  log: Log,
  memory: LoopMemory,
  slot: string,
  result: Extract<FinishResult, { readonly kind: 'wait' }>,
): void {
  const key = `${slot}:${result.why}`;
  if (memory.releaseSaid.has(key)) return;
  memory.releaseSaid.add(key);
  const until = result.until === undefined ? {} : { until: isoOf(result.until) };
  log.event({ slot, event: 'finish-wait', detail: { why: result.why, ...until } });
}

export function settleFinishWait(
  log: Log,
  memory: LoopMemory,
  slot: string,
  input: { readonly result: FinishResult; readonly now: number },
): void {
  const { result } = input;
  if (result.kind === 'busy') return;
  if (result.kind === 'wait') {
    noteFinishWait(memory, slot, input.now, result.until);
    waited(log, memory, slot, result);
    return;
  }
  if (!memory.finishRetry.has(slot)) return;
  clearFinishWait(memory, slot);
  forgetSaid(memory, slot);
  log.event({ slot, event: 'finish-resumed', detail: { next: result.kind } });
}
