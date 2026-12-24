import { isoOf } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import type { LoopMemory } from './loop-context.ts';
import { ownershipOf } from './loop-owner.ts';
import type { FinishResult } from './finish-types.ts';

const FIRST_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 300_000;
const WAKE_AFTER_MS = 30_000;

export function noteFinishWait(
  memory: LoopMemory,
  slot: string,
  now: number,
  until?: number,
): void {
  const before = memory.finishRetry.get(slot);
  const wait = before === undefined ? FIRST_WAIT_MS : Math.min(before.wait * 2, LONGEST_WAIT_MS);
  memory.finishRetry.set(slot, {
    at: Math.max(now + wait, until ?? 0),
    wait,
    owner: ownershipOf(memory, slot),
    notBefore: until ?? 0,
    since: now,
    woken: before !== undefined && (before.woken || now < before.at),
  });
}

export function clearFinishWait(memory: LoopMemory, slot: string): void {
  memory.finishRetry.delete(slot);
}

export function finishWokenBy(
  memory: LoopMemory,
  slot: string,
  now: number,
): 'own' | 'lost' | undefined {
  const held = memory.finishRetry.get(slot);
  if (held === undefined || now >= held.at) return undefined;
  const owner = ownershipOf(memory, slot);
  if (owner === 'unknown') {
    if (held.owner !== 'unknown') memory.finishRetry.set(slot, { ...held, owner });
    return undefined;
  }
  if (held.woken || now - held.since < WAKE_AFTER_MS) return undefined;
  return owner === held.owner || now < held.notBefore ? undefined : owner;
}

export function finishWaitOver(memory: LoopMemory, slot: string, now: number): boolean {
  const held = memory.finishRetry.get(slot);
  return held === undefined || now >= held.at || finishWokenBy(memory, slot, now) !== undefined;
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
