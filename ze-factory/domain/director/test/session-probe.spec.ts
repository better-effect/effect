import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { DEFAULT_TUNING, holdPolicyOf, isoOf, startedHold } from '@better-effect/zf-model';
import type { HoldCause, HoldRecord } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import { SAMPLE_TIME, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { dueNowFor } from '../src/holds.ts';
import type { Steps } from '../src/steps.ts';
import { build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const NOW = SAMPLE_TIME;
const MINUTE = 60_000;
const HOUR = 3_600_000;
const SLOT = 'mbp-worker-1';
const SCOPE = `slot:${SLOT}` as const;
const DIALOG = [
  'Some tool wants to run a command',
  'Do you want to proceed?',
  '❯ 1. Yes',
  '  2. No',
].join('\n');
const PARKED = sampleSlot({
  session: { ...sampleSlot().session, state: 'needs-person' },
});

function parkOf(cause: HoldCause, patch: Partial<HoldRecord> = {}): HoldRecord {
  const [made] = startedHold([], {
    scope: SCOPE,
    cause,
    evidence: 'seed',
    now: NOW,
    policy: holdPolicyOf(DEFAULT_TUNING.breakers, SCOPE, cause),
  });
  if (made === undefined) return panic(new Error('no record'));
  return { ...made, nextProbeAt: isoOf(NOW - MINUTE), ...patch };
}

function bed(cause: HoldCause, over: Partial<Steps> = {}, screen = DIALOG) {
  return build(over, sampleState({ slots: [PARKED], holds: [parkOf(cause)] }), [
    { name: SLOT, slot: SLOT, kind: 'claude', status: 'blocked', screen },
  ]);
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

function sentKeys(driven: Driven): number {
  return driven.parts.core.calls.filter((call) => call.method === 'keys' || call.method === 'send')
    .length;
}

describe('session park probes: unit tests generated from this BDD description: Given a slot that is parked for a start screen, a blocked dialog, a withheld esc or a harness that did not exit, When its park becomes due, Then the probe reads the screen and sends no key, a screen that still shows a dialog fails the probe with a longer wait, a screen that is gone lifts the park and lets the next start run, a screen that cannot be read fails the probe, and a harness that now exits lifts its park', () => {
  it('[ADPK-07] a start screen that still shows a dialog fails the probe with attempt 2 and no key is sent (valid)', async () => {
    const parts = bed('start-screen');
    const driven = drive(parts);
    expect(await driven.until(() => holdsOf(parts.cell.get())[0]?.attempt === 2, 8)).toBe(true);
    expect(holdsOf(parts.cell.get())[0]?.evidence).toBe('Some tool wants to run a command');
    expect(sentKeys(driven)).toBe(0);
    expect(parts.cell.get().slots[0]?.session.state).toBe('needs-person');
    await stopped(driven);
  });

  it('[ADPK-08] a screen that is gone lifts the park, sets the session to not-started and logs slot-unparked (valid)', async () => {
    const parts = build({}, sampleState({ slots: [PARKED], holds: [parkOf('start-screen')] }), [
      { name: SLOT, slot: SLOT, kind: 'claude', status: 'idle', screen: '$ ' },
    ]);
    const driven = drive(parts);
    expect(await driven.until(() => holdsOf(parts.cell.get()).length === 0, 8)).toBe(true);
    expect(parts.cell.get().slots[0]?.session.state).toBe('not-started');
    expect(parts.log.events.map((event) => event.event)).toContain('slot-unparked');
    expect(sentKeys(driven)).toBe(0);
    await stopped(driven);
  });

  it('[ADPK-09] a screen that cannot be read fails the probe and keeps the park (exceptional)', async () => {
    const parts = bed('start-screen');
    parts.core.failAll('down');
    const driven = drive(parts);
    expect(await driven.until(() => (holdsOf(parts.cell.get())[0]?.attempt ?? 0) >= 2, 8)).toBe(
      true,
    );
    expect(holdsOf(parts.cell.get())[0]?.evidence).toContain('cannot be read');
    await stopped(driven);
  });

  it('[ADPK-10] a harness that now exits lifts its park and sets the session to cleared, and one that does not keeps it (valid, invalid)', async () => {
    let outcome: 'ended' | 'needs-person' = 'needs-person';
    const parts = bed('harness-no-exit', { endSession: () => done(outcome) });
    const driven = drive(parts);
    expect(await driven.until(() => (holdsOf(parts.cell.get())[0]?.attempt ?? 0) >= 2, 8)).toBe(
      true,
    );
    expect(parts.cell.get().slots[0]?.session.state).toBe('needs-person');
    outcome = 'ended';
    const [first] = holdsOf(parts.cell.get());
    await parts.clock.advance(HOUR);
    expect(first?.cause).toBe('harness-no-exit');
    expect(await driven.until(() => holdsOf(parts.cell.get()).length === 0, 20)).toBe(true);
    expect(parts.cell.get().slots[0]?.session.state).toBe('cleared');
    await stopped(driven);
  });

  it('[ADPK-11] a blocked dialog and a withheld esc are probed by the screen too (valid)', async () => {
    for (const cause of ['blocked-dialog', 'esc-withheld'] as const) {
      const parts = bed(cause);
      const driven = drive(parts);
      expect(await driven.until(() => (holdsOf(parts.cell.get())[0]?.attempt ?? 0) >= 2, 8)).toBe(
        true,
      );
      expect(sentKeys(driven)).toBe(0);
      await stopped(driven);
    }
  });

  it('[ADPK-12] the waits of a start screen park grow 15, 30, 60, 120 and stop at 240 minutes (valid)', () => {
    const policy = holdPolicyOf(DEFAULT_TUNING.breakers, SCOPE, 'start-screen');
    expect(policy.baseMs).toBe(15 * MINUTE);
    expect(policy.maxMs).toBe(240 * MINUTE);
    const waits = [1, 2, 3, 4, 5, 6].map((attempt) =>
      Math.min(policy.baseMs * 2 ** (attempt - 1), policy.maxMs),
    );
    expect(waits.map((ms) => ms / MINUTE)).toStrictEqual([15, 30, 60, 120, 240, 240]);
  });

  it('[ADPK-13] dueNowFor makes the start-screen parks of the slots of one harness due now and leaves the others (valid)', () => {
    const other = sampleSlot({ slot: 'mbp-worker-2', harness: 'codex' });
    const state = sampleState({ slots: [sampleSlot(), other] });
    const later = isoOf(NOW + HOUR);
    const holds = [
      parkOf('start-screen', { nextProbeAt: later }),
      { ...parkOf('start-screen', { nextProbeAt: later }), scope: 'slot:mbp-worker-2' as const },
      parkOf('esc-withheld', { nextProbeAt: later }),
    ];
    const moved = dueNowFor(holds, 'start-screen', 'claude', state, NOW);
    expect(moved.map((record) => record.nextProbeAt)).toStrictEqual([isoOf(NOW), later, later]);
  });
});
