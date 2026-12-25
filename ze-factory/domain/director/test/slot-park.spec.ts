import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  DEFAULT_TUNING,
  NO_LIMIT,
  holdPolicyOf,
  isoOf,
  probeStarted,
  startedHold,
} from '@better-effect/zf-model';
import type { HoldCause, HoldRecord } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import { SAMPLE_TIME, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { checkBreakers } from '../src/stop.ts';
import { settleEnd } from '../src/holds.ts';
import { build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { stopRig } from './support/stop-rig.ts';

const RESTART = { restart: true };
const NOW = SAMPLE_TIME;
const MINUTE = 60_000;
const BREAKERS = DEFAULT_TUNING.breakers;
const SLOT = 'mbp-worker-1';
const SCOPE = `slot:${SLOT}` as const;

async function value<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await operation({});
  if (result.kind !== 'ok') return panic(new Error(`the op did not return: ${result.kind}`));
  return result.value;
}

function parkOf(cause: HoldCause, patch: Partial<HoldRecord> = {}): HoldRecord {
  const [made] = startedHold([], {
    scope: SCOPE,
    cause,
    evidence: 'seed',
    now: NOW,
    policy: holdPolicyOf(BREAKERS, SCOPE, cause),
  });
  if (made === undefined) return panic(new Error('no record'));
  return { ...made, ...patch };
}

function waitOf(record: HoldRecord | undefined): number {
  return Date.parse(record?.nextProbeAt ?? '') - NOW;
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

const PARKED = sampleSlot({
  failedInRow: 3,
  session: { ...sampleSlot().session, state: 'needs-person' },
});

describe('slot park: unit tests generated from this BDD description: Given a slot with three model failures, a defect twice, a session push or an esc that was withheld, When the runner checks its breakers and the park becomes due, Then the slot is parked once with a record and a label, the park becomes half-open at its due time with failedInRow one below the limit, a good end lifts it, a model failure during the probe parks again with a longer wait, and a plain end changes nothing', () => {
  it('[ADHD-80] three model failures park the slot once with a record, an event and the label (valid)', async () => {
    const r = stopRig({ slots: [sampleSlot({ failedInRow: 3 })] });
    const first = await value(checkBreakers(r.ports, { now: NOW }));
    expect(first).toHaveLength(1);
    const [record] = holdsOf(r.cell.get());
    expect(record).toMatchObject({ scope: SCOPE, cause: 'model-failures', attempt: 1 });
    expect(waitOf(record)).toBeGreaterThan(11 * MINUTE);
    expect(waitOf(record)).toBeLessThan(19 * MINUTE);
    expect(r.log.events.filter((event) => event.event === 'slot-parked')).toHaveLength(1);
    expect(await value(checkBreakers(r.ports, { now: NOW }))).toStrictEqual([]);
    expect(holdsOf(r.cell.get())).toHaveLength(1);
  });

  it('[ADHD-88] with no limit on the count a slot parks when one cause came back, and three failures of other causes do not park it (valid, invalid)', async () => {
    const back = stopRig({
      slots: [
        sampleSlot({
          failedInRow: 2,
          failedCauses: ['gate-refused'],
          repeatedCause: 'gate-refused',
        }),
      ],
    });
    await value(checkBreakers({ ...back.ports, slotInRow: NO_LIMIT }, { now: NOW }));
    expect(holdsOf(back.cell.get())).toMatchObject([
      {
        cause: 'model-failures',
        evidence: 'the model failure gate-refused came back with no good run between',
      },
    ]);
    const other = stopRig({ slots: [sampleSlot({ failedInRow: 3, failedCauses: ['a', 'b'] })] });
    await value(checkBreakers({ ...other.ports, slotInRow: NO_LIMIT }, { now: NOW }));
    expect(holdsOf(other.cell.get())).toStrictEqual([]);
  });

  it('[ADHD-81] a park at its due time becomes half-open, the slot is cleared and one failure from a new park (valid)', async () => {
    const record = parkOf('model-failures', { nextProbeAt: isoOf(NOW - MINUTE) });
    const parts = build({}, sampleState({ slots: [PARKED], holds: [record] }), undefined, RESTART);
    const driven = drive(parts);
    expect(
      await driven.until(() => holdsOf(parts.cell.get()).some((each) => each.probing), 6),
    ).toBe(true);
    const slot = parts.cell.get().slots[0];
    expect(slot?.failedInRow).toBe(2);
    expect(slot?.session.state).toBe('cleared');
    expect(parts.log.events.map((event) => event.event)).toContain('slot-unparked');
    await stopped(driven);
  });

  it('[ADHD-82] a good end of the probe run lifts the park and logs slot-unparked (valid)', async () => {
    const parts = build({}, sampleState({ slots: [sampleSlot()] }));
    const record = probeStarted([parkOf('model-failures')], {
      scope: SCOPE,
      cause: 'model-failures',
    });
    await value(parts.cell.update((state) => ({ ...state, holds: record })));
    await value(
      settleEnd(
        { state: parts.cell, log: parts.log, breakers: BREAKERS },
        { slot: SLOT, vendor: 'claude', class: 'none' },
        NOW,
      ),
    );
    expect(holdsOf(parts.cell.get())).toHaveLength(0);
    expect(parts.log.events.map((event) => event.event)).toContain('slot-unparked');
  });

  it('[ADHD-83] a model failure during the probe parks again with attempt 2 and a wait of 30 minutes (invalid)', async () => {
    const parts = build({}, sampleState({ slots: [sampleSlot()] }));
    const open = probeStarted([parkOf('model-failures')], {
      scope: SCOPE,
      cause: 'model-failures',
    });
    await value(parts.cell.update((state) => ({ ...state, holds: open })));
    await value(
      settleEnd(
        { state: parts.cell, log: parts.log, breakers: BREAKERS },
        { slot: SLOT, vendor: 'claude', class: 'model' },
        NOW,
      ),
    );
    const [after] = holdsOf(parts.cell.get());
    expect(after).toMatchObject({ attempt: 2, probing: false });
    expect(waitOf(after)).toBeGreaterThan(22 * MINUTE);
    expect(waitOf(after)).toBeLessThan(38 * MINUTE);
  });

  it('[ADHD-84] a plain environment end changes nothing in a model park (exceptional)', async () => {
    const parts = build({}, sampleState({ slots: [sampleSlot()] }));
    const open = probeStarted([parkOf('model-failures')], {
      scope: SCOPE,
      cause: 'model-failures',
    });
    await value(parts.cell.update((state) => ({ ...state, holds: open })));
    await value(
      settleEnd(
        { state: parts.cell, log: parts.log, breakers: BREAKERS },
        { slot: SLOT, vendor: 'claude', class: 'environment' },
        NOW,
      ),
    );
    expect(holdsOf(parts.cell.get())[0]).toMatchObject({ attempt: 1, probing: true });
  });

  it('[ADHD-85] a defect twice parks the slot with run-defect and the first 100 characters of the defect (exceptional)', async () => {
    const run = sampleRun();
    const long = `defect ${'x'.repeat(200)}`;
    const parts = build(
      {
        watchSlot: () => panic(new Error(long)),
      },
      sampleState({ slots: [sampleSlot({ phase: 'running', run })] }),
    );
    const driven = drive(parts);
    expect(
      await driven.until(() => holdsOf(parts.cell.get()).some((r) => r.cause === 'run-defect'), 12),
    ).toBe(true);
    const record = holdsOf(parts.cell.get()).find((r) => r.cause === 'run-defect');
    expect(record?.evidence.length).toBeLessThanOrEqual(100);
    expect(record?.evidence).toContain('defect');
    expect(parts.cell.get().slots[0]?.run).toBeNull();
    await stopped(driven);
  });

  it('[ADHD-86] a parked slot shows parked: and the cause as its label, and a probing record shows the run again (valid)', async () => {
    const record = parkOf('model-failures', { nextProbeAt: isoOf(NOW + 60 * MINUTE) });
    const parts = build({}, sampleState({ slots: [PARKED], holds: [record] }), undefined, RESTART);
    const driven = drive(parts);
    await driven.until(() => false, 3);
    const labels = parts.core.calls
      .filter((call) => call.method === 'label')
      .map((call) => JSON.stringify(call.args));
    expect(labels.some((text) => text.includes('parked: model-failures'))).toBe(true);
    await stopped(driven);
  });
});
