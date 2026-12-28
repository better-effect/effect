import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK, err, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { HeavyLanes } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { heavyQueue } from '../src/queue.ts';
import type { HeavyRequest } from '../src/queue-state.ts';

const SETTLE_MS = 40;
const NEVER = (): boolean => false;
const GATE = { kind: 'gate', issue: 7, label: 'vocabulary', gate: 'vocabulary' } as const;
const INSTALL = { kind: 'prepare', issue: 7, label: 'pnpm install' } as const;

function rigOf(input: { readonly prepareWidth?: number; readonly prepareLanes?: HeavyLanes }) {
  const log = fakeLog();
  const queue = heavyQueue(
    {
      clock: DEFAULT_CLOCK,
      log,
      lanes: memoryLanes(1),
      shortLanes: memoryLanes(1),
      ...(input.prepareLanes === undefined ? {} : { prepareLanes: input.prepareLanes }),
      pid: 1,
      home: '/h',
    },
    {
      width: 1,
      shortWidth: 1,
      ...(input.prepareWidth === undefined ? {} : { prepareWidth: input.prepareWidth }),
      slowWaitMs: 600_000,
      pollMs: 1,
    },
  );
  const began: string[] = [];
  const release = Promise.withResolvers<null>();
  const work = (name: string): Op<string> =>
    op('work')(async () => {
      began.push(name);
      await release.promise;
      return name;
    });
  const start = async (request: HeavyRequest) => run(queue.run(request, NEVER, work(request.slot)));
  return { log, queue, began, release, start };
}

async function turns(): Promise<void> {
  await DEFAULT_CLOCK.sleep(SETTLE_MS);
}

describe('lanes of the prepare jobs: unit tests generated from this BDD description: Given a heavy queue with one short lane, When a prepare job arrives while a short gate runs, Then with lanes of its own the prepare job starts at once and its width bounds it, a background prepare job comes after a claimed one, with a width of 0 or no lanes it waits for the short lane as before, spare for the group prepare follows the group that the prepare jobs use, prepare lanes that break let the job run, and the events of a prepare job name one job, its label and its group (HVQ-130 to HVQ-135)', () => {
  it('[HVQ-130] a prepare job starts beside a short gate that holds the only short lane (valid)', async () => {
    const rig = rigOf({ prepareWidth: 1, prepareLanes: memoryLanes(1) });
    const jobs = [rig.start({ ...GATE, slot: 'gate' }), rig.start({ ...INSTALL, slot: 'one' })];
    await turns();
    expect(rig.began).toStrictEqual(['gate', 'one']);
    rig.release.resolve(null);
    await Promise.all(jobs);
  });

  it('[HVQ-131] the prepare width bounds the prepare jobs, and a background job comes after a claimed job that came later (valid)', async () => {
    const rig = rigOf({ prepareWidth: 1, prepareLanes: memoryLanes(1) });
    const jobs = [
      rig.start({ ...INSTALL, slot: 'one' }),
      rig.start({ ...INSTALL, slot: 'pool', background: true }),
      rig.start({ ...INSTALL, slot: 'two' }),
    ];
    await turns();
    expect(rig.began).toStrictEqual(['one']);
    rig.release.resolve(null);
    await Promise.all(jobs);
    expect(rig.began).toStrictEqual(['one', 'two', 'pool']);
  });

  it('[HVQ-132] a width of 0 and missing lanes keep the prepare job behind the short gate (invalid)', async () => {
    for (const input of [{ prepareWidth: 0, prepareLanes: memoryLanes(1) }, { prepareWidth: 2 }]) {
      const rig = rigOf(input);
      const jobs = [rig.start({ ...GATE, slot: 'gate' }), rig.start({ ...INSTALL, slot: 'one' })];
      await turns();
      expect(rig.began).toStrictEqual(['gate']);
      rig.release.resolve(null);
      await Promise.all(jobs);
      expect(rig.began).toStrictEqual(['gate', 'one']);
    }
  });

  it('[HVQ-133] spare for the group prepare reads its own lanes when it has them, and the short lanes when it has none (valid)', async () => {
    for (const [input, spare] of [
      [{ prepareWidth: 1, prepareLanes: memoryLanes(1) }, true],
      [{}, false],
    ] as const) {
      const rig = rigOf(input);
      const gate = rig.start({ ...GATE, slot: 'gate' });
      await turns();
      expect(rig.queue.spare?.('prepare')).toBe(spare);
      rig.release.resolve(null);
      await gate;
    }
  });

  it('[HVQ-134] prepare lanes that break let the job run without a lane (exceptional)', async () => {
    const broken: HeavyLanes = {
      take: () => async () =>
        Promise.resolve(
          err(new StateError({ message: 'no folder', file: '/lanes', problems: [] })),
        ),
    };
    const rig = rigOf({ prepareWidth: 1, prepareLanes: broken });
    const job = rig.start({ ...INSTALL, slot: 'one' });
    await turns();
    expect(rig.began).toStrictEqual(['one']);
    rig.release.resolve(null);
    expect(await job).toMatchObject({ kind: 'ok', value: { kind: 'ran', value: 'one' } });
  });

  it('[HVQ-135] the three events of a prepare job hold one job id, the label and the group prepare, and the start gives the count of the jobs that passed it (valid)', async () => {
    const rig = rigOf({ prepareWidth: 1, prepareLanes: memoryLanes(1) });
    rig.release.resolve(null);
    await Promise.all([
      rig.start({ ...INSTALL, slot: 'one' }),
      rig.start({ ...INSTALL, slot: 'pool', background: true }),
      rig.start({ ...INSTALL, slot: 'two' }),
    ]);
    const events = rig.log.events.filter((event) => event.slot === 'pool');
    expect(events.map((event) => event.event)).toStrictEqual([
      'heavy-queued',
      'heavy-started',
      'heavy-ended',
    ]);
    expect(new Set(events.map((event) => event.detail?.['job'])).size).toBe(1);
    for (const event of events) {
      expect(event.detail).toMatchObject({ label: 'pnpm install', group: 'prepare' });
    }
    expect(events[1]?.detail).toMatchObject({ passed: 1 });
  });
});
