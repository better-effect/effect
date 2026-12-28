import { describe, expect, it } from '@rstest/core';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { holdsOf } from '@better-effect/zf-state';
import type { Steps } from '../src/steps.ts';
import { WATCH_MEMORY, build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const RUN = sampleRun();
const running = sampleSlot({ phase: 'running', run: RUN });
const EMPTY = { claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: undefined };

function watchMissing(): Steps['watchSlot'] {
  return () =>
    done({
      kind: 'keep',
      memory: { ...WATCH_MEMORY, missedTicks: 1 },
      lastActivityAt: 0,
    });
}

function bed(over: Partial<Steps> = {}) {
  return build({ watchSlot: watchMissing(), ...over }, sampleState({ slots: [running] }));
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

function coreHolds(driven: Driven) {
  return holdsOf(driven.parts.cell.get()).filter((record) => record.cause === 'core-down');
}

function ensured(driven: Driven): number {
  return driven.parts.steps.calls.filter((call) => call === 'ensureSlots').length;
}

describe('core down hold: unit tests generated from this BDD description: Given a loop whose watches miss their answers, When the core stops answering for the configured seconds, Then the runner holds with the cause core-down and never ends, probes the core by itself, passes when it answers again, prepares the slots again when its id is new, and a short silence or one missed tick holds nothing', () => {
  it('[ADHD-50] ten minutes with no answer start one hold, and a new core id lifts it and prepares the slots again (valid)', async () => {
    const parts = bed();
    const driven = drive(parts);
    await driven.until(() => false, 2);
    parts.core.failAll('down');
    expect(await driven.until(() => coreHolds(driven).length > 0, 20)).toBe(true);
    await driven.until(() => false, 40);
    expect(coreHolds(driven)).toHaveLength(1);
    expect(ensured(driven)).toBe(1);
    parts.core.failAll(undefined);
    parts.core.setInstanceID('server-2');
    expect(await driven.until(() => coreHolds(driven).length === 0, 140)).toBe(true);
    expect(ensured(driven)).toBe(2);
    expect(parts.cell.get().coreId).toBe('server-2');
    expect(driven.end()).toBeUndefined();
    expect(parts.steps.calls).not.toContain('stopNow');
    expect(parts.steps.calls).not.toContain('applyStop');
    expect(parts.core.calls.some((call) => call.method === 'keys')).toBe(false);
    const starts = parts.log.events.filter((event) => event.event === 'hold-start');
    expect(starts).toHaveLength(1);
    expect(starts[0]?.detail).toMatchObject({ scope: 'runner', cause: 'core-down' });
    await stopped(driven);
  });

  it('[ADHD-51] one missed tick while the core answers starts no hold (invalid)', async () => {
    const parts = bed();
    const driven = drive(parts);
    await driven.until(() => false, 12);
    expect(coreHolds(driven)).toHaveLength(0);
    expect(driven.end()).toBeUndefined();
    await stopped(driven);
  });

  it('[ADHD-52] a core that says no for less than the configured seconds starts no hold (invalid)', async () => {
    const parts = bed();
    const driven = drive(parts);
    await driven.until(() => false, 2);
    parts.core.setAnswers(false);
    await driven.until(() => false, 4);
    parts.core.setAnswers(true);
    await driven.until(() => false, 12);
    expect(coreHolds(driven)).toHaveLength(0);
    await stopped(driven);
  });

  it('[ADHD-53] an answer call that throws counts as down and the evidence names the missed ticks (exceptional)', async () => {
    const parts = bed();
    const driven = drive(parts);
    await driven.until(() => false, 2);
    parts.core.failAll('down');
    expect(await driven.until(() => coreHolds(driven).length > 0, 20)).toBe(true);
    expect(coreHolds(driven)[0]?.evidence).toMatch(/missed ticks/u);
    expect(driven.end()).toBeUndefined();
    await stopped(driven);
  });

  it('[ADHD-54] a core that answers again with the same id lifts the hold and prepares nothing again (valid)', async () => {
    const parts = bed();
    const driven = drive(parts);
    await driven.until(() => false, 2);
    parts.core.setAnswers(false);
    expect(await driven.until(() => coreHolds(driven).length > 0, 20)).toBe(true);
    parts.core.setAnswers(true);
    expect(await driven.until(() => coreHolds(driven).length === 0, 140)).toBe(true);
    expect(ensured(driven)).toBe(1);
    await stopped(driven);
  });

  it('[ADHD-55] while the core is held no claim is made, and a core that still says no keeps the hold with a longer wait (valid)', async () => {
    const claims: number[] = [];
    const parts = bed({
      claimForFreeSlots: () => {
        claims.push(1);
        return done(EMPTY);
      },
    });
    const driven = drive(parts);
    await driven.until(() => false, 2);
    parts.core.setAnswers(false);
    expect(await driven.until(() => coreHolds(driven).length > 0, 20)).toBe(true);
    const seen = claims.length;
    await driven.until(() => (coreHolds(driven)[0]?.attempt ?? 0) >= 2, 40);
    expect(coreHolds(driven)[0]?.attempt).toBeGreaterThanOrEqual(2);
    expect(claims).toHaveLength(seen);
    await stopped(driven);
  });
});
