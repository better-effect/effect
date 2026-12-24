import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import {
  DEFAULT_TUNING,
  holdPolicyOf,
  isoOf,
  slotParked,
  startedHold,
} from '@better-effect/zf-model';
import type { HoldRecord } from '@better-effect/zf-model';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import { holdsOf } from '@better-effect/zf-state';
import { SAMPLE_TIME, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { drive, TEXTS } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { testDeps } from './support/context.ts';
import { quietSteps } from './support/quiet-steps.ts';

const SLOT = 'mbp-worker-1';

function park(): HoldRecord {
  const scope = `slot:${SLOT}` as const;
  const [made] = startedHold([], {
    scope,
    cause: 'harness-left-out',
    evidence: 'left out at the restart',
    now: SAMPLE_TIME - 3_600_000,
    policy: holdPolicyOf(DEFAULT_TUNING.breakers, scope, 'harness-left-out'),
  });
  if (made === undefined) return panic(new Error('no record'));
  return { ...made, nextProbeAt: isoOf(SAMPLE_TIME - 60_000) };
}

function rigOf(login: 'subscription' | 'unknown') {
  const parked = sampleSlot({
    slot: SLOT,
    harness: 'claude',
    session: { state: 'needs-person', clearedAt: null, startedIn: null, lastTryAt: null },
  });
  return testDeps({
    steps: quietSteps(),
    texts: TEXTS,
    state: sampleState({ slots: [parked], holds: [park()] }),
    harnesses: fakeHarnesses({ claude: { login } }),
  });
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

describe('harness left out: unit tests generated from this BDD description: Given a slot that is parked with the cause harness-left-out because the checks of its harness failed at a restart, When the probe is due, Then a harness whose login now answers subscription unparks the slot so that it starts again, a harness that still answers unknown keeps the park with a longer wait, and the runner never ends by itself', () => {
  it('[ADHD-120] a login that answers subscription unparks the slot with a session that starts again (valid)', async () => {
    const parts = rigOf('subscription');
    const driven = drive(parts);
    expect(await driven.until(() => !slotParked(holdsOf(parts.cell.get()), SLOT), 8)).toBe(true);
    expect(parts.cell.get().slots[0]?.session.state).not.toBe('needs-person');
    expect(driven.end()).toBeUndefined();
    await stopped(driven);
  });

  it('[ADHD-121] a login that answers unknown keeps the park with attempt 2 and no end (invalid)', async () => {
    const parts = rigOf('unknown');
    const driven = drive(parts);
    await driven.until(() => (holdsOf(parts.cell.get())[0]?.attempt ?? 1) > 1, 8);
    const [record] = holdsOf(parts.cell.get());
    expect(record).toMatchObject({ cause: 'harness-left-out', attempt: 2 });
    expect(record?.evidence).toContain('login is unknown');
    expect(driven.end()).toBeUndefined();
    await stopped(driven);
  });

  it('[ADHD-122] a harness that the plan does not know fails the probe and keeps the park (exceptional)', async () => {
    const parts = testDeps({
      steps: quietSteps(),
      texts: TEXTS,
      state: sampleState({
        slots: [sampleSlot({ slot: SLOT, harness: 'claude' })],
        holds: [park()],
      }),
      harnesses: [],
    });
    const driven = drive(parts);
    await driven.until(() => (holdsOf(parts.cell.get())[0]?.attempt ?? 1) > 1, 8);
    expect(holdsOf(parts.cell.get())[0]?.evidence).toBe('the harness is not known');
    await stopped(driven);
  });
});
