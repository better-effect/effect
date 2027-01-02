import type { Pick } from '@better-effect/tools-pick';
import { skipOf } from '@better-effect/zf-model';
import type { Skip, SkipCode, SlotRecord } from '@better-effect/zf-model';
import type { Deferral } from './candidate-check.ts';
import { RESERVED } from './candidate-order.ts';
import type { HoldCheck } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { countSkip } from './slot-pass.ts';

export function unknownState(): Skip {
  return skipOf('unknown', 'unknown state');
}

export const DEFER_CODE: Readonly<Record<Deferral['why'], SkipCode>> = Object.freeze({
  handoff: 'cooldown',
  'young-issue': 'cooldown',
  'released-ref': 'claim-ref',
  'orphan-ref': 'claim-ref',
});
export const TAKE_OVER_CODE: Readonly<Record<'other-took' | 'unknown', SkipCode>> = Object.freeze({
  'other-took': 'live-claim',
  unknown: 'unknown',
});
export const CLEAR_REF_CODE: Readonly<Record<'newer-claim' | 'unknown', SkipCode>> = Object.freeze({
  'newer-claim': 'live-claim',
  unknown: 'unknown',
});

export function noteOnce(ports: CandidatePorts, key: string, say: () => void): void {
  if (ports.memory.said.has(key)) return;
  ports.memory.said.add(key);
  say();
}

function saidKey(line: Pick, skip: Skip): string {
  return `${String(line.number)}:${skip.code}:${skip.why}`;
}

export function skipped(
  ports: CandidatePorts,
  slot: SlotRecord,
  line: Pick,
  skip: Skip,
): { readonly kind: 'next' } {
  ports.log.event({
    slot: slot.slot,
    event: 'line-skipped',
    detail: { issue: line.number, why: skip.why, code: skip.code },
  });
  ports.memory.skipSaid.add(saidKey(line, skip));
  countSkip(ports.memory, slot.slot, skip.code);
  return { kind: 'next' };
}

export function skippedQuiet(
  ports: CandidatePorts,
  slot: SlotRecord,
  line: Pick,
  skip: Skip,
): { readonly kind: 'next' } {
  if (skip.why === RESERVED || ports.memory.skipSaid.has(saidKey(line, skip))) {
    countSkip(ports.memory, slot.slot, skip.code);
    return { kind: 'next' };
  }
  return skipped(ports, slot, line, skip);
}

export function skippedStop(
  ports: CandidatePorts,
  told: Set<string>,
  stop: { readonly slot: SlotRecord; readonly line: Pick; readonly skip: Skip },
): { readonly kind: 'next' } {
  const { slot, line, skip } = stop;
  const key = `${slot.slot}:${skip.why}`;
  if (told.has(key)) {
    countSkip(ports.memory, slot.slot, skip.code);
    return { kind: 'next' };
  }
  told.add(key);
  return skipped(ports, slot, line, skip);
}

export function heldEvent(
  ports: CandidatePorts,
  slot: SlotRecord,
  line: Pick,
  hold: HoldCheck,
): void {
  if (hold.kind === 'held-invalid') {
    ports.log.event({
      slot: slot.slot,
      event: 'limit-invalid',
      detail: { key: hold.guard, issue: line.number },
    });
  }
}
