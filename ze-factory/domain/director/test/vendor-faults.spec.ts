import { describe, expect, it } from '@rstest/core';
import { SAMPLE_TIME, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import {
  PROBE_ENDED,
  erroredSlots,
  goodTurn,
  oneSessionEvidence,
  providerWaiting,
  waitKindOf,
} from '../src/vendor-faults.ts';
import type { VendorFacts } from '../src/vendor-faults.ts';
import type { WatchMemory } from '../src/watch.ts';
import { WATCH_MEMORY } from './support/drive.ts';

const NOW = SAMPLE_TIME;
const MINUTE = 60_000;
const WINDOW = { now: NOW, windowMs: 10 * MINUTE, goodAt: undefined };

function waits(said: string, minutesAgo = 1): WatchMemory {
  return { ...WATCH_MEMORY, providerSaid: said, providerSince: NOW - minutesAgo * MINUTE };
}

function running(slot: string, vendor = 'Anthropic') {
  return sampleSlot({ slot, vendor, phase: 'running', run: sampleRun({ runId: `run-${slot}` }) });
}

function factsOf(watch: Readonly<Record<string, WatchMemory>>, vendor?: string): VendorFacts {
  return {
    state: sampleState({
      slots: [...Object.keys(watch).map((slot) => running(slot, vendor)), sampleSlot()],
    }),
    watch: new Map(Object.entries(watch).map(([slot, memory]) => [`run-${slot}`, memory])),
    scope: 'vendor:anthropic',
  };
}

describe('vendor faults: unit tests generated from this BDD description: Given the watch memories of the running slots, When the runner asks what they prove about a vendor, Then a statement of the provider and an error of one session are two kinds of wait, only a new end of a turn with a result is a good turn, and only distinct slots of that vendor with a new error and no good turn after it count', () => {
  it('[ADVF-01] waitKindOf tells a provider statement from a session error, and no wait gives none (valid, exceptional)', () => {
    expect(waitKindOf(waits('usage-limit'))).toBe('provider');
    expect(waitKindOf(waits('agent-error'))).toBe('session');
    expect(waitKindOf({ ...WATCH_MEMORY, providerSaid: 'agent-error' })).toBe('none');
    expect(waitKindOf(undefined)).toBe('none');
  });

  it('[ADVF-02] a turn is good when a working session goes idle or done with its result (valid)', () => {
    const before: WatchMemory = { ...WATCH_MEMORY, status: 'working' };
    for (const status of ['idle', 'done'] as const) {
      expect(goodTurn(before, { kind: 'turn-ended', memory: { ...before, status } })).toBe(true);
    }
  });

  it('[ADVF-03] an old result after a restart, a result seen again, a result next to an error and a turn with no result are no good turn (invalid, exceptional)', () => {
    const before: WatchMemory = { ...WATCH_MEMORY, status: 'working' };
    const idle: WatchMemory = { ...before, status: 'idle' };
    expect(goodTurn(undefined, { kind: 'turn-ended', memory: idle })).toBe(false);
    expect(goodTurn(idle, { kind: 'turn-ended', memory: idle })).toBe(false);
    expect(goodTurn(before, { kind: 'turn-ended', memory: { ...before, status: 'error' } })).toBe(
      false,
    );
    expect(goodTurn(before, { kind: 'keep', memory: idle, lastActivityAt: 0 })).toBe(false);
    expect(goodTurn(before, { kind: 'end', cause: 'agent-error', stopped: true })).toBe(false);
  });

  it('[ADVF-04] providerWaiting reads the vendor in any letter case and does not count a session error or another vendor (valid, invalid)', () => {
    expect(providerWaiting(factsOf({ w1: waits('usage-limit') }))).toBe(true);
    expect(providerWaiting(factsOf({ w1: waits('agent-error') }))).toBe(false);
    expect(providerWaiting(factsOf({ w1: waits('usage-limit') }, 'OpenAI'))).toBe(false);
    expect(providerWaiting(factsOf({}))).toBe(false);
  });

  it('[ADVF-05] erroredSlots names each slot with a session error inside the window (valid)', () => {
    const facts = factsOf({
      w1: waits('agent-error', 1),
      w2: waits('agent-error', 9),
      w3: waits('agent-error', 10),
      w4: waits('usage-limit', 1),
      w5: WATCH_MEMORY,
    });
    expect(erroredSlots(facts, WINDOW)).toStrictEqual(['w1', 'w2']);
  });

  it('[ADVF-06] an error from before the last good turn, an error of another vendor and a run with no memory do not count (invalid, exceptional)', () => {
    const facts = factsOf({ w1: waits('agent-error', 1), w2: waits('agent-error', 5) });
    expect(erroredSlots(facts, { ...WINDOW, goodAt: NOW - 3 * MINUTE })).toStrictEqual(['w1']);
    expect(erroredSlots(factsOf({ w1: waits('agent-error') }, 'OpenAI'), WINDOW)).toHaveLength(0);
    expect(erroredSlots({ ...facts, watch: new Map() }, WINDOW)).toHaveLength(0);
  });

  it('[ADVF-07] the error of one session and the end of one probe run are evidence about one session (valid)', () => {
    expect(oneSessionEvidence('agent-error')).toBe(true);
    expect(oneSessionEvidence(`${PROBE_ENDED}environment`)).toBe(true);
  });

  it('[ADVF-08] a statement of the provider and the error of three slots are evidence about the vendor (invalid)', () => {
    expect(oneSessionEvidence('usage-limit')).toBe(false);
    expect(oneSessionEvidence('agent-error on 3 slots in 10 minutes')).toBe(false);
  });

  it('[ADVF-09] an empty text and a text that only holds the probe words later are no evidence about one session (exceptional)', () => {
    expect(oneSessionEvidence('')).toBe(false);
    expect(oneSessionEvidence(`usage-limit, then ${PROBE_ENDED}environment`)).toBe(false);
  });
});
