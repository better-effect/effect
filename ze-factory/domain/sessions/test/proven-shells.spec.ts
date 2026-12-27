import { describe, expect, it } from '@rstest/core';
import type { FakeTerminal } from '@better-effect/zf-testkit';
import { sampleAnswer, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { ensureSlots } from '../src/sessions.ts';
import type { EnsureInput, EnsureReport } from '../src/session-types.ts';
import { SERVER, drive, methodsOf, sessionRig, valueOf } from '../src/testkit/session-kit.ts';
import type { Rig } from '../src/testkit/session-kit.ts';

const MODEL = 'claude-sonnet-5-5';
const nameOf = (at: number): string => `mbp-worker-${String(at)}`;
const countTo = (count: number): readonly number[] =>
  Array.from({ length: count }, (_, at) => at + 1);

function rigOf(count: number, terminals: readonly FakeTerminal[]): Rig {
  const slots = countTo(count).map((at) =>
    sampleSlot({
      slot: nameOf(at),
      agentId: `octo/mbp/${nameOf(at)}`,
      model: MODEL,
      terminal: { name: nameOf(at), address: `t${String(at)}` },
    }),
  );
  return sessionRig({ state: sampleState({ slots }), core: { coreId: SERVER, terminals } });
}

function shells(count: number): readonly FakeTerminal[] {
  return countTo(count).map((at) => ({ name: nameOf(at), address: `t${String(at)}` }));
}

async function ensured(
  rig: Rig,
  workers: number,
  over: Partial<EnsureInput> = {},
): Promise<EnsureReport | undefined> {
  const answer = sampleAnswer({ lines: [{ harness: 'claude', model: MODEL, workers }] });
  const input = { answer, coreId: SERVER, listSlots: true, ...over };
  return valueOf(await drive(ensureSlots(rig.deps, input)({}), rig.clock));
}

const startsOf = (report: EnsureReport | undefined): readonly string[] =>
  (report?.reports ?? []).map((each) => each.start);

describe('the start of slots from one list of terminals', () => {
  it('[PVS-01] 200 idle shells are ready after one list and no call for a slot (valid)', async () => {
    const rig = rigOf(200, shells(200));
    const report = await ensured(rig, 200);
    expect(startsOf(report)).toHaveLength(200);
    expect(new Set(startsOf(report))).toStrictEqual(new Set(['ready']));
    expect(methodsOf(rig.core)).toStrictEqual(['terminals']);
    const [slot] = rig.cell.get().slots;
    expect(slot?.session).toMatchObject({ state: 'cleared', startedIn: SERVER });
    expect(rig.log.events).toContainEqual({ event: 'slots-proven', detail: { slots: 200 } });
  });

  it('[PVS-02] with the key off, or with no id of the host, each slot is read alone (valid)', async () => {
    for (const over of [{ listSlots: false }, { coreId: undefined }]) {
      const rig = rigOf(2, shells(2));
      expect(startsOf(await ensured(rig, 2, over))).toStrictEqual(['ready', 'ready']);
      expect(methodsOf(rig.core).filter((name) => name === 'agent')).toHaveLength(2);
      expect(rig.log.events.map((each) => each.event)).not.toContain('slots-proven');
    }
  });

  it('[PVS-03] a resumed start gives a proven slot as ready and leaves only the others for later (valid)', async () => {
    const rig = rigOf(2, [
      { name: nameOf(1), address: 't1' },
      { name: nameOf(2), address: 't2', foreground: ['vim'] },
    ]);
    const report = await ensured(rig, 2, { resumed: true });
    expect(startsOf(report)).toStrictEqual(['ready', 'not-started']);
  });

  it('[PVS-04] a busy program is no idle shell: the slot is read alone and not started (invalid)', async () => {
    const rig = rigOf(1, [{ name: nameOf(1), address: 't1', foreground: ['vim'] }]);
    const report = await ensured(rig, 1);
    expect(report?.reports[0]).toMatchObject({
      start: 'not-started',
      why: 'another program runs in the terminal: vim',
    });
  });

  it('[PVS-05] a harness that the checks left out stays parked, also with a proven shell (invalid)', async () => {
    const rig = rigOf(1, shells(1));
    const report = await ensured(rig, 1, { leftOut: ['claude'] });
    expect(startsOf(report)).toStrictEqual(['needs-person']);
  });

  it('[PVS-06] a list that fails ends the start with the fault of the host (exceptional)', async () => {
    const rig = rigOf(1, shells(1));
    rig.core.failNext('terminals', 'no_answer');
    expect(await ensured(rig, 1)).toBeUndefined();
    expect(rig.cell.get().slots[0]?.session.state).toBe('ready');
  });
});
