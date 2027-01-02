import { describe, expect, it } from '@rstest/core';
import { sampleAnswer, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { SlotRecord } from '@better-effect/zf-model';
import { parkSlot } from '@better-effect/zf-state';
import { ensureSlots } from '../src/sessions.ts';
import { teamPlansOf } from '../src/team-change.ts';
import { SERVER, callsOf, drive, sessionRig, valueOf } from '../src/testkit/session-kit.ts';
import type { Rig } from '../src/testkit/session-kit.ts';

const SLOT = 'mbp-lead';
const SONNET = 'claude-sonnet-5-5';
const CODE = { job: 'lead', harness: 'code', model: 'none', everyMinutes: 10 };
const REAL = { ...CODE, harness: 'claude', model: SONNET };
const CLEARED = { state: 'cleared', clearedAt: null, startedIn: null, lastTryAt: null } as const;
const LEASE_RUN = sampleRun({ state: 'job' });

function answerWith(line: typeof CODE) {
  return sampleAnswer({ lines: [], jobs: [line] });
}

function slotOf(patch: Partial<SlotRecord>): SlotRecord {
  const agentId = `octo/mbp/${SLOT}`;
  return sampleSlot({ slot: SLOT, agentId, role: 'lead', run: LEASE_RUN, phase: 'free', ...patch });
}

const CODE_SLOT = slotOf({
  harness: 'code',
  model: 'none',
  vendor: 'code',
  terminal: null,
  session: CLEARED,
  runsDone: 3,
  failedInRow: 2,
  failedCauses: ['timeout'],
  repeatedCause: 'timeout',
});
const REAL_SLOT = slotOf({ terminal: { name: SLOT, address: 't1' } });

function rigOf(slots: readonly SlotRecord[]): Rig {
  const terminals = slots.some(({ terminal }) => terminal !== null)
    ? [{ name: SLOT, address: 't1', slot: SLOT }]
    : [];
  return sessionRig({ state: sampleState({ slots }), core: { coreId: SERVER, terminals } });
}

async function ensure(rig: Rig, line: typeof CODE) {
  const input = { answer: answerWith(line), jobs: ['lead'], coreId: SERVER };
  return valueOf(await drive(ensureSlots(rig.deps, input)({}), rig.clock));
}

function touched(rig: Rig): number {
  return ['open', 'send', 'keys', 'label'].flatMap((name) => callsOf(rig.core, name)).length;
}

describe('the slot of a job with no session', () => {
  it('[CSL-01] a new slot gets no terminal, its session counts as cleared and its report is ready (valid)', async () => {
    const rig = rigOf([]);
    const report = await ensure(rig, CODE);
    expect(report?.reports).toStrictEqual([
      { slot: SLOT, harness: 'code', model: 'none', start: 'ready', why: undefined },
    ]);
    expect(rig.cell.get().slots[0]).toMatchObject({
      slot: SLOT,
      harness: 'code',
      vendor: 'code',
      terminal: null,
      run: null,
      session: { state: 'cleared' },
    });
    expect(touched(rig)).toBe(0);
  });

  it('[CSL-02] after a restart the slot stays as it was: with a lease run, in the middle of a pass and with no run (valid)', async () => {
    const slots = [
      CODE_SLOT,
      { ...CODE_SLOT, phase: 'ordered' as const },
      { ...CODE_SLOT, run: null },
    ];
    for (const slot of slots) {
      const rig = rigOf([slot]);
      await ensure(rig, CODE);
      expect(rig.cell.get().slots).toStrictEqual([slot]);
      expect(touched(rig)).toBe(0);
    }
  });

  it('[CSL-06] a slot that is parked stays parked when the slots are ensured again (exceptional)', async () => {
    const rig = rigOf([{ ...CODE_SLOT, run: null }]);
    const { clock, parkPolicy: policy } = rig.deps;
    const hold = {
      slot: SLOT,
      cause: 'job-passes' as const,
      evidence: 'three',
      now: clock.now(),
      policy,
    };
    valueOf(await drive(parkSlot(rig.cell, hold)({}), rig.clock));
    const parked = rig.cell.get();
    expect(parked.slots[0]?.session.state).toBe('needs-person');
    await ensure(rig, CODE);
    expect(rig.cell.get()).toStrictEqual(parked);
    expect(touched(rig)).toBe(0);
  });

  it('[CSL-03] a slot that had a real harness becomes a code slot when it is free, and waits while a pass runs (valid, invalid)', async () => {
    const free = rigOf([REAL_SLOT]);
    const report = await ensure(free, CODE);
    expect(report?.warnings).toStrictEqual([
      `${SLOT}: left its terminal ${SLOT} open; a person ends it`,
    ]);
    expect(free.cell.get().slots[0]).toMatchObject({
      harness: 'code',
      terminal: null,
      run: LEASE_RUN,
    });
    const busy = rigOf([{ ...REAL_SLOT, phase: 'running' }]);
    expect((await ensure(busy, CODE))?.reports[0]?.start).toBe('reused');
    expect(busy.cell.get().slots[0]?.harness).toBe('claude');
  });

  it('[CSL-04] a code slot with a lease run whose job got a model opens a terminal and starts its harness (valid)', async () => {
    const rig = rigOf([CODE_SLOT]);
    const report = await ensure(rig, REAL);
    expect(report?.reports[0]?.start).toBe('ready');
    expect(callsOf(rig.core, 'open')).toHaveLength(1);
    const record = rig.cell.get().slots[0];
    expect(record).toMatchObject({ harness: 'claude', vendor: 'claude', run: LEASE_RUN });
    expect(record?.terminal).not.toBeNull();
  });

  it('[CSL-05] the plan of a code job needs no vendor of its model, and a real harness with an unknown model is refused (valid, invalid)', () => {
    const plansOf = (line: typeof CODE) =>
      teamPlansOf({ answer: answerWith(line), jobs: ['lead'], vendorOf: () => undefined });
    const plans = plansOf(CODE);
    expect(
      plans.kind === 'ok' ? plans.value.map(({ vendor }) => vendor) : plans.kind,
    ).toStrictEqual(['code']);
    expect(plansOf(REAL).kind).toBe('failure');
  });

  it('[CSL-07] [regression] a real slot with a run and no agent in its terminal is left to the recover: no terminal opens, nothing starts and the record stays (exceptional)', async () => {
    for (const terminal of [{ name: SLOT, address: 't1' }, null]) {
      const slot = slotOf({ terminal, phase: 'running' });
      const rig = rigOf([slot]);
      const report = await ensure(rig, { ...REAL, harness: slot.harness, model: slot.model });
      expect(report?.reports[0]?.start).toBe('reused');
      expect(rig.cell.get().slots).toStrictEqual([slot]);
      expect(touched(rig)).toBe(0);
    }
  });

  it('[CSL-08] [regression] a cleared slot without a terminal still changes its harness and keeps its lease', async () => {
    const rig = rigOf([{ ...REAL_SLOT, terminal: null, session: CLEARED }]);
    await ensure(rig, CODE);
    expect(rig.cell.get().slots[0]).toMatchObject({
      harness: 'code',
      model: 'none',
      vendor: 'code',
      run: LEASE_RUN,
      terminal: null,
      session: { state: 'cleared' },
    });
    expect(touched(rig)).toBe(0);
  });
});
