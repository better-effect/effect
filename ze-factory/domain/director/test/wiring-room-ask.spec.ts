import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { DirectorConfig, RoomPoolSetting } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import type { Exec } from '@better-effect/zf-ports';
import { SAMPLE_SLOT, fakeGit, sampleKnowledge, scriptedExec } from '@better-effect/zf-testkit';
import { placesAtStop } from '../src/loop-jobs.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { requestContextOf } from '../src/wiring-deps.ts';
import { takeRoomOf } from '../src/wiring-pool.ts';
import { tuningOf } from '../src/wiring-tuning.ts';
import { testDeps, testHeavy } from './support/context.ts';
import { fakeHeavyJobs } from './support/heavy-jobs.ts';

const MAIN = 'a'.repeat(40);
const SEED = 'octo/mbp/pool@20261224T100000Z';
const SEED_PATH = '/main/.worktrees/scratch/pool/room-20261224T100000Z';
const POOL: RoomPoolSetting = {
  size: 2,
  everySeconds: 20,
  maxAgeMinutes: 1440,
  minFreeGb: 1,
  clone: true,
};

function contextOf(patch: Partial<DirectorConfig>, exec: Exec = scriptedExec()) {
  const base = testDeps();
  const git = fakeGit({ remote: { 'origin/main': MAIN } });
  const c: WiringContext = {
    plan: { ...base.plan, config: { ...base.plan.config, ...patch } },
    deps: { ...base.deps, exec },
    core: base.core,
    tracker: base.tracker,
    git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  const queued = () => base.log.events.filter((event) => event.event === 'heavy-queued');
  return { base, c, queued };
}

function withSeed(c: WiringContext): void {
  c.memory.pool.entries.set(SEED, {
    mark: SEED,
    since: 0,
    flag: { aborted: false },
    path: SEED_PATH,
    status: 'ready',
    note: { sha: MAIN, at: '', modules: 'x', projects: [], steps: {} },
  });
}

async function takenBy(cloneOnAsk: boolean, asked: boolean) {
  const places: string[] = [];
  const { base, c, queued } = contextOf({ roomPool: { ...POOL, cloneOnAsk } }, () =>
    op('looks-at-the-places')(async () => {
      places.push(...placesAtStop(c.heavy, fakeHeavyJobs()).map((place) => place.kind));
      return Promise.resolve({ code: 0, stdout: '', stderr: '' });
    }),
  );
  withSeed(c);
  const asker = asked ? { slot: SAMPLE_SLOT, issue: 7, follows: true } : undefined;
  const { takeRoom } = takeRoomOf(c, asker);
  const add = { kind: 'detached', path: '/main/.worktrees/x', commitish: MAIN } as const;
  if (takeRoom === undefined) return undefined;
  valueOf(await run(takeRoom({ add, runId: 'octo/mbp/w@x', instance: 'i' })));
  return { seedStays: c.memory.pool.entries.has(SEED), queued: queued(), places, log: base.log };
}

describe('wiring of the room asks and of the prepare steps: unit tests generated from this BDD description: Given a wiring context, When a request runs a prepare step or asks for a room, Then with prepareStepsApart the step is queued as a prepare job and without it as a request, with cloneOnAsk an ask that names its slot leaves the seed in the pool and runs its commands as prepare jobs of that slot, an ask with no slot and an ask without the key take the seed as before, a pool of size 0 gives no rooms, skipMatchedInstall reaches the prepare only when it is on, and a prepare step of a request that runs at a resume stop keeps its place, because it runs on the plain exec and ends with the runner (WRA-01 to WRA-05)', () => {
  it('[WRA-01] a prepare step of a request follows the key prepareStepsApart, and any other command stays a request (valid, invalid)', async () => {
    for (const [prepareStepsApart, kind] of [
      [true, 'prepare'],
      [false, 'request'],
    ] as const) {
      const { heavyQueue } = testDeps().plan.config;
      const { c, queued } = contextOf({ heavyQueue: { ...heavyQueue, prepareStepsApart } });
      const { exec } = requestContextOf(c, SAMPLE_SLOT, { aborted: false });
      await run(exec({ command: 'pnpm', args: ['install'], timeout: 1000, prepares: true }));
      await run(exec({ command: 'pnpm', args: ['nx'], timeout: 1000 }));
      expect(queued().map((event) => event.detail?.['kind'])).toStrictEqual([kind, 'request']);
    }
  });

  it('[WRA-02] with cloneOnAsk the seed stays, and the commands of the new room are prepare jobs of the slot that asks, which keep their place at a stop (valid)', async () => {
    const taken = await takenBy(true, true);
    expect(taken?.seedStays).toBe(true);
    expect(taken?.queued.length).toBeGreaterThan(0);
    expect(taken?.places).toContain('prepare');
    for (const event of taken?.queued ?? []) {
      expect(event).toMatchObject({ slot: SAMPLE_SLOT, detail: { kind: 'prepare', issue: 7 } });
    }
  });

  it('[WRA-03] an ask with no slot and an ask without the key make no room, and a pool of size 0 gives no rooms (invalid)', async () => {
    expect((await takenBy(true, false))?.queued).toStrictEqual([]);
    expect((await takenBy(false, true))?.queued).toStrictEqual([]);
    const { c } = contextOf({ roomPool: { ...POOL, size: 0, cloneOnAsk: true } });
    expect(takeRoomOf(c, { slot: SAMPLE_SLOT, issue: 7, follows: false })).toStrictEqual({});
  });

  it('[WRA-04] skipMatchedInstall reaches the prepare when it is on, and is left out when it is off or missing (valid, invalid)', () => {
    expect(tuningOf(contextOf({ skipMatchedInstall: true }).c).prepare.skipMatchedInstall).toBe(
      true,
    );
    expect(tuningOf(contextOf({ skipMatchedInstall: false }).c).prepare).not.toHaveProperty(
      'skipMatchedInstall',
    );
    expect(tuningOf(contextOf({}).c).prepare).not.toHaveProperty('skipMatchedInstall');
  });

  it('[WRA-05] with detached jobs on, a prepare step that a request runs at the stop still keeps its place, with the key and without it (valid)', async () => {
    for (const [prepareStepsApart, kind] of [
      [true, 'prepare'],
      [false, 'request'],
    ] as const) {
      const { heavyQueue } = testDeps().plan.config;
      const seen: unknown[] = [];
      const { c } = contextOf({ heavyQueue: { ...heavyQueue, prepareStepsApart } }, () =>
        op('looks-at-the-places')(async () => {
          seen.push(...placesAtStop(c.heavy, fakeHeavyJobs()).map((place) => place.kind));
          return Promise.resolve({ code: 0, stdout: '', stderr: '' });
        }),
      );
      const { exec } = requestContextOf(c, SAMPLE_SLOT, { aborted: false });
      await run(exec({ command: 'pnpm', args: ['install'], timeout: 1000, prepares: true }));
      expect(seen).toStrictEqual([kind]);
    }
  });
});
