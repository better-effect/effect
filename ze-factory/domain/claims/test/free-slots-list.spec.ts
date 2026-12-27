import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { SlotRecord } from '@better-effect/zf-model';
import { fakeSessionHost, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { FakeSessionHost, FakeTerminal } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { probeFreeSlots } from '../src/free-slot.ts';
import { candidateRig } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const nameOf = (at: number): string => `mbp-worker-${String(at)}`;
const addressOf = (at: number): string => `t${String(at)}`;

function slotOf(at: number, over: Partial<SlotRecord> = {}): SlotRecord {
  return sampleSlot({
    slot: nameOf(at),
    agentId: `octo/mbp/${nameOf(at)}`,
    terminal: { name: nameOf(at), address: addressOf(at) },
    ...over,
  });
}

interface World {
  readonly r: CandidateRig;
  readonly core: FakeSessionHost;
}

function worldOf(
  slots: readonly SlotRecord[],
  terminals: readonly FakeTerminal[],
  listSlots = true,
): World {
  const base = candidateRig({ numbers: [], state: sampleState({ slots: [...slots] }) });
  const core = fakeSessionHost({ terminals });
  return { r: { ...base, core, ports: { ...base.ports, core, listSlots } }, core };
}

function shells(count: number, listSlots: boolean): World {
  const all = Array.from({ length: count }, (_, at) => at + 1);
  return worldOf(
    all.map((at) => slotOf(at)),
    all.map((at) => ({ name: nameOf(at), address: addressOf(at) })),
    listSlots,
  );
}

async function tick({ r }: World): Promise<ClaimTick> {
  const done = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  return done.kind === 'ok' ? done.value : panic(new Error(`the tick ended with ${done.kind}`));
}

function readsOf(core: FakeSessionHost): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const { method } of core.calls) counts[method] = (counts[method] ?? 0) + 1;
  return counts;
}

const ONE: readonly FakeTerminal[] = [{ name: nameOf(1), address: addressOf(1) }];

const STATES: readonly FakeTerminal[] = [
  { name: nameOf(1), address: addressOf(1) },
  { name: nameOf(2), address: addressOf(2), kind: 'claude', status: 'idle' },
  { name: nameOf(3), address: addressOf(3), kind: 'codex', status: 'done' },
  { name: nameOf(4), address: addressOf(4), kind: 'claude', status: 'working' },
  { name: nameOf(5), address: addressOf(5), kind: 'grok', status: 'blocked' },
  { name: nameOf(6), address: addressOf(6), kind: 'claude', status: 'unknown' },
  { name: nameOf(7), address: addressOf(7), foreground: ['less'] },
];

describe('free-slots-list: unit tests generated from this BDD description: Given free worker slots and the switch listSlots, When the claim step looks which slots are free, Then 20 and 200 slots cost one list and no single read, and with the switch off two reads for each slot (FSL-01, FSL-02); the list gives the same free slots as the single reads for each state of a terminal, and a slot with a run is never free (FSL-03, FSL-04); a slot whose terminal is gone or has another address gets the single reads (FSL-05); a name that only a foreign terminal has is not free (FSL-06); a list that fails gives the single reads and one warning until it works again, and a host with no answer frees no slot (FSL-07); and no slot costs no call (FSL-08)', () => {
  it('[FSL-01] 20 and 200 free slots cost one list and no single read, in each round (valid)', async () => {
    for (const count of [20, 200]) {
      const world = shells(count, true);
      expect((await tick(world)).idle).toHaveLength(count);
      expect(readsOf(world.core)).toStrictEqual({ terminals: 1 });
    }
  });

  it('[FSL-02] with the switch off each free slot costs two reads and no list (valid)', async () => {
    for (const count of [20, 200]) {
      const world = shells(count, false);
      expect((await tick(world)).idle).toHaveLength(count);
      expect(readsOf(world.core)).toStrictEqual({ agent: count, foreground: count });
    }
  });

  it('[FSL-03] the list and the single reads give the same free slots for each state of a terminal (valid, invalid)', async () => {
    const slots = STATES.map((_, at) => slotOf(at + 1));
    const listed = await tick(worldOf(slots, STATES, true));
    const alone = await tick(worldOf(slots, STATES, false));
    expect(listed.idle.toSorted()).toStrictEqual([nameOf(1), nameOf(2), nameOf(3)]);
    expect(alone.idle.toSorted()).toStrictEqual(listed.idle.toSorted());
  });

  it('[FSL-04] a slot with a run is not free, also when its terminal shows an idle shell, and an unknown foreground is not free (invalid)', async () => {
    const busy = slotOf(1, { phase: 'running', run: sampleRun({ issue: 7 }) });
    expect((await tick(worldOf([busy], ONE))).idle).toStrictEqual([]);
    const world = worldOf([slotOf(1)], ONE);
    world.core.setForeground(nameOf(1), undefined);
    expect((await tick(world)).idle).toStrictEqual([]);
  });

  it('[FSL-05] only a slot that the list does not prove gets the single reads, and a terminal that is gone sets the session back (exceptional)', async () => {
    const world = worldOf(
      [slotOf(1), slotOf(2), slotOf(3)],
      [...ONE, { name: nameOf(2), address: 'moved' }],
    );
    expect((await tick(world)).idle.toSorted()).toStrictEqual([nameOf(1), nameOf(2)]);
    expect(readsOf(world.core)).toStrictEqual({ terminals: 1, agent: 2, foreground: 2 });
    const gone = world.r.cell.get().slots.find((slot) => slot.slot === nameOf(3));
    expect(gone?.session.state).toBe('not-started');
  });

  it('[FSL-06] a name that only a foreign terminal has is not free, costs no single read and warns once (invalid)', async () => {
    const world = worldOf(
      [slotOf(1)],
      ONE.map((each) => ({ ...each, ours: false })),
    );
    expect((await tick(world)).idle).toStrictEqual([]);
    expect((await tick(world)).idle).toStrictEqual([]);
    expect(readsOf(world.core)).toStrictEqual({ terminals: 2 });
    expect(world.r.log.warnings).toHaveLength(1);
    expect(world.r.log.warnings[0]).toContain('not_ours');
  });

  it('[FSL-07] a list that fails gives the single reads and one warning until it works again; a host with no answer frees no slot (exceptional)', async () => {
    const { r, core } = worldOf([slotOf(1)], ONE);
    const probe = async (): Promise<string | undefined> => {
      const done = await probeFreeSlots(r.ports, r.cell.get().slots)({});
      return done.kind === 'ok' ? done.value.get(nameOf(1))?.kind : done.kind;
    };
    const failed = async (): Promise<string | undefined> => {
      core.failNext('terminals', 'timeout');
      return probe();
    };
    expect([await failed(), await failed()]).toStrictEqual(['seen', 'seen']);
    expect(r.log.warnings).toHaveLength(1);
    expect([await probe(), await failed()]).toStrictEqual(['seen', 'seen']);
    expect(r.log.warnings).toHaveLength(2);
    core.failAll('timeout');
    expect(await probe()).toBe('silent');
  });

  it('[FSL-08] with no free slot the host is not asked (exceptional)', async () => {
    const world = worldOf([], ONE);
    expect((await tick(world)).idle).toStrictEqual([]);
    expect(world.core.calls).toStrictEqual([]);
  });
});
