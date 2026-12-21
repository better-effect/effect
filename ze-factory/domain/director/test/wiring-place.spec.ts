import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { RunRecord, SlotRole } from '@better-effect/zf-model';
import { roomPathOf, scratchRootOf } from '@better-effect/zf-worktrees';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { placeFor, placeOfFacts } from '../src/wiring-place.ts';
import type { PlaceFacts } from '../src/wiring-place.ts';
import { testDeps, testHeavy } from './support/context.ts';

const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;
const TREE = `${SAMPLE_MAIN_CLONE}/.worktrees/issue-3562`;
const GIT_DIR = `${COMMON_DIR}/worktrees/issue-3562`;
const FACTS: PlaceFacts = {
  mainClone: SAMPLE_MAIN_CLONE,
  commonDir: COMMON_DIR,
  nxCache: `${SAMPLE_MAIN_CLONE}/.nx/cache`,
  runDir: `${COMMON_DIR}/scratch/run-1`,
  scratchRoot: `${COMMON_DIR}/scratch/run-1.d`,
  worktree: TREE,
  gitDir: GIT_DIR,
};

function runWith(worktree: RunRecord['worktree']): RunRecord {
  return sampleRun({ worktree });
}

function contextOf(
  record: RunRecord | null,
  texts: Readonly<Record<string, string>> = {},
  role: SlotRole = 'worker',
  sandboxWorkOrders = true,
) {
  const base = testDeps({
    state: sampleState({ slots: [sampleSlot({ phase: 'ordered', run: record, role })] }),
    texts,
    plan: { config: sampleConfig({ sandboxWorkOrders }) },
  });
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: COMMON_DIR,
  };
  return { c, base };
}

async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

const OWN_TREE = {
  path: TREE,
  name: 'issue-3562',
  branch: 'issue-3562',
  detached: false,
  scratch: false,
  madeByThisRun: true,
} as const;

describe('wiring place: unit tests generated from this BDD description: Given a slot with a run, When the director builds the place of the harness, Then the root is the worktree of the run or a room that the director makes for an order with no worktree, the writable set is exactly the worktree, the run folder, the objects, refs and logs of the common git directory, the own git directory read from the gitdir line of the worktree, the nx cache and the scratch root, or for a room the run folder, the nx cache and the scratch root, and the place is refused with a log event when a path is relative, when the git directory cannot be read, when the writable set holds the main clone or the common git directory, or when the room cannot be made, and the flag confine is true only for a worker order when the config sandboxWorkOrders is true', () => {
  it('[ADPL-01] a worktree order gets the exact writable set of the worktree, never the main clone and never the whole common git directory (valid)', async () => {
    const { c } = contextOf(runWith(OWN_TREE), {
      [`${TREE}/.git`]: `gitdir: ${GIT_DIR}\n`,
    });
    const place = await valueOf(placeFor(c)(SAMPLE_SLOT));
    const run1 = sampleRun();
    expect(place).toStrictEqual({
      root: TREE,
      writable: [
        TREE,
        run1.runDir,
        `${COMMON_DIR}/objects`,
        `${COMMON_DIR}/refs`,
        `${COMMON_DIR}/logs`,
        GIT_DIR,
        path.join(c.plan.mainClone, c.plan.config.nxCacheFolder),
        scratchRootOf(c.plan.mainClone, c.plan.config.worktreesFolder, run1.runId),
      ],
      confine: true,
    });
    expect(place?.writable).not.toContain(SAMPLE_MAIN_CLONE);
    expect(place?.writable).not.toContain(COMMON_DIR);
  });

  it('[ADPL-02] an order with no worktree gets a room that the director makes once, with the run folder, the nx cache and the scratch root as writable set (valid)', async () => {
    const { c, base } = contextOf(runWith(null));
    const room = roomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, sampleRun().runId);
    const first = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(first).toStrictEqual({
      root: room,
      writable: [
        room,
        sampleRun().runDir,
        path.join(c.plan.mainClone, c.plan.config.nxCacheFolder),
        scratchRootOf(c.plan.mainClone, c.plan.config.worktreesFolder, sampleRun().runId),
      ],
      confine: true,
    });
    expect(base.log.events.find((event) => event.event === 'room-ready')?.detail).toStrictEqual({
      path: room,
      how: 'made',
    });
    const second = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(second?.root).toBe(room);
    expect(base.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(1);
    expect(
      base.log.events.filter((event) => event.event === 'room-ready')[1]?.detail,
    ).toStrictEqual({
      path: room,
      how: 'reused',
    });
  });

  it('[ADPL-03] a relative gitdir line is read against the worktree and refuses the place when it is not directly under the worktrees folder of the common git directory (invalid)', async () => {
    const { c, base } = contextOf(runWith(OWN_TREE), {
      [`${TREE}/.git`]: 'gitdir: ../.git/worktrees/issue-3562\n',
    });
    expect(await valueOf(placeFor(c)(SAMPLE_SLOT))).toBeUndefined();
    expect(base.log.events.find((event) => event.event === 'place-refused')).toMatchObject({
      slot: SAMPLE_SLOT,
      detail: {
        reason: `the git directory ${SAMPLE_MAIN_CLONE}/.worktrees/.git/worktrees/issue-3562 is not directly under ${COMMON_DIR}/worktrees`,
      },
    });
  });

  it('[ADPL-04] a .git file that cannot be read or has no gitdir line refuses the place (invalid, exceptional)', async () => {
    const missing = contextOf(runWith(OWN_TREE));
    expect(await valueOf(placeFor(missing.c)(SAMPLE_SLOT))).toBeUndefined();
    expect(
      missing.base.log.events.find((event) => event.event === 'place-refused')?.detail,
    ).toStrictEqual({ reason: `the git directory of ${TREE} cannot be read` });
    const garbled = contextOf(runWith(OWN_TREE), { [`${TREE}/.git`]: 'not a gitdir line' });
    expect(await valueOf(placeFor(garbled.c)(SAMPLE_SLOT))).toBeUndefined();
  });

  it('[ADPL-05] a writable set that holds the main clone or the common git directory refuses the place (invalid)', () => {
    expect(placeOfFacts({ ...FACTS, gitDir: SAMPLE_MAIN_CLONE }, undefined)).toStrictEqual({
      kind: 'refused',
      why: `the writable set holds the main clone ${SAMPLE_MAIN_CLONE}`,
    });
    expect(placeOfFacts({ ...FACTS, gitDir: `${COMMON_DIR}/` }, undefined)).toStrictEqual({
      kind: 'refused',
      why: `the writable set holds the git directory ${COMMON_DIR}/`,
    });
    expect(placeOfFacts({ ...FACTS, nxCache: SAMPLE_MAIN_CLONE }, undefined).kind).toBe('refused');
    expect(placeOfFacts({ ...FACTS, scratchRoot: COMMON_DIR }, undefined).kind).toBe('refused');
  });

  it('[ADPL-06] a relative root, run folder or nx cache and a root that is the main clone refuse the place (invalid)', () => {
    expect(placeOfFacts({ ...FACTS, runDir: 'runs/one' }, undefined)).toStrictEqual({
      kind: 'refused',
      why: 'the path runs/one is not absolute',
    });
    expect(placeOfFacts({ ...FACTS, worktree: 'wt/relative' }, undefined).kind).toBe('refused');
    expect(placeOfFacts({ ...FACTS, nxCache: '.nx/cache' }, undefined).kind).toBe('refused');
    expect(placeOfFacts({ ...FACTS, worktree: SAMPLE_MAIN_CLONE }, undefined).kind).toBe('refused');
    expect(
      placeOfFacts({ ...FACTS, worktree: undefined, gitDir: undefined }, undefined),
    ).toStrictEqual({ kind: 'refused', why: 'there is no folder for the order' });
  });

  it('[ADPL-07] a slot with no run gets no place and a log event (exceptional)', async () => {
    const { c, base } = contextOf(null);
    expect(await valueOf(placeFor(c)(SAMPLE_SLOT))).toBeUndefined();
    expect(await valueOf(placeFor(c)('nobody'))).toBeUndefined();
    expect(
      base.log.events
        .filter((event) => event.event === 'place-refused')
        .map((event) => event.detail),
    ).toStrictEqual([{ reason: 'there is no run' }, { reason: 'there is no run' }]);
  });

  it('[ADPL-08] a room path that another run holds refuses the place with the reason of the room (invalid)', async () => {
    const { c, base } = contextOf(runWith(null));
    const room = roomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, sampleRun().runId);
    await valueOf(base.git.addWorktree({ kind: 'detached', path: room, commitish: 'origin/main' }));
    await valueOf(base.git.markWorktree(room, 'another-run', 'other-instance'));
    expect(await valueOf(placeFor(c)(SAMPLE_SLOT))).toBeUndefined();
    const refused = base.log.events.find((event) => event.event === 'place-refused');
    expect(refused?.detail).toStrictEqual({
      reason: `room: the mark of the room ${room} is "another-run", not this run`,
    });
  });

  it('[ADPL-09] a plan scratch worktree under the scratch root is the root of its own order with the same writable rules (valid)', async () => {
    const scratch = `${scratchRootOf(SAMPLE_MAIN_CLONE, '.worktrees', sampleRun().runId)}/red-review-7`;
    const { c } = contextOf(runWith({ ...OWN_TREE, path: scratch, scratch: true }), {
      [`${scratch}/.git`]: `gitdir: ${COMMON_DIR}/worktrees/red-review-7\n`,
    });
    const place = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(place?.root).toBe(scratch);
    expect(place?.writable).toContain(`${COMMON_DIR}/worktrees/red-review-7`);
  });

  it('[ADPL-12] a writable folder that contains the main clone or the common git directory refuses the place, not only an equal one (invalid)', () => {
    const parent = path.dirname(SAMPLE_MAIN_CLONE);
    expect(placeOfFacts({ ...FACTS, nxCache: parent }, undefined)).toStrictEqual({
      kind: 'refused',
      why: `the writable folder ${parent} contains the main clone ${SAMPLE_MAIN_CLONE}`,
    });
    expect(placeOfFacts({ ...FACTS, runDir: '/' }, undefined).kind).toBe('refused');
    const outside = {
      ...FACTS,
      commonDir: '/elsewhere/git/.git',
      gitDir: '/elsewhere/git/.git/worktrees/w',
    };
    expect(placeOfFacts({ ...outside, scratchRoot: '/elsewhere' }, undefined)).toStrictEqual({
      kind: 'refused',
      why: '/elsewhere contains the git directory /elsewhere/git/.git',
    });
    expect(placeOfFacts({ ...outside, scratchRoot: '/elsewhere/git/' }, undefined).kind).toBe(
      'refused',
    );
    expect(placeOfFacts({ ...outside, scratchRoot: '/elsewhere/gitx' }, undefined).kind).toBe('ok');
    expect(placeOfFacts({ ...FACTS, nxCache: `${parent}/other-clone/.nx` }, undefined).kind).toBe(
      'ok',
    );
  });

  it('[ADPL-13] the gitdir line of the worktree is resolved against the worktree and must be directly under the worktrees folder of the common git directory (valid, invalid)', async () => {
    const relativeOK = contextOf(runWith(OWN_TREE), {
      [`${TREE}/.git`]: 'gitdir: ../../.git/worktrees/issue-3562\n',
    });
    const place = await valueOf(placeFor(relativeOK.c)(SAMPLE_SLOT));
    expect(place?.writable).toContain(GIT_DIR);
    const bad = [
      '/etc',
      `${COMMON_DIR}/worktrees`,
      `${COMMON_DIR}/worktrees/a/b`,
      `${COMMON_DIR}/other/issue-3562`,
      COMMON_DIR,
      `${COMMON_DIR}/worktrees/../objects`,
    ];
    for (const dir of bad) {
      const refused = contextOf(runWith(OWN_TREE), { [`${TREE}/.git`]: `gitdir: ${dir}\n` });
      expect(await valueOf(placeFor(refused.c)(SAMPLE_SLOT))).toBeUndefined();
      expect(refused.base.log.events.some((event) => event.event === 'place-refused')).toBe(true);
    }
  });

  it('[ADPL-10] a job order of every job role gets the same writable set with confine false, and a worker order gets confine true (valid, invalid)', async () => {
    for (const role of ['sweep', 'watch', 'polish', 'heal'] as const) {
      const job = contextOf(runWith(null), {}, role);
      const place = await valueOf(placeFor(job.c)(SAMPLE_SLOT));
      const worker = contextOf(runWith(null));
      const expected = await valueOf(placeFor(worker.c)(SAMPLE_SLOT));
      expect(place).toStrictEqual({ ...expected, confine: false });
      expect(expected?.confine).toBe(true);
    }
    const tree = contextOf(
      runWith(OWN_TREE),
      { [`${TREE}/.git`]: `gitdir: ${GIT_DIR}\n` },
      'sweep',
    );
    expect((await valueOf(placeFor(tree.c)(SAMPLE_SLOT)))?.confine).toBe(false);
  });

  it('[ADPL-14] with the config sandboxWorkOrders off or missing, a worker order gets confine false and keeps its root and writable folders; a job order stays confine false when it is on (valid, invalid)', async () => {
    const stood = { [`${TREE}/.git`]: `gitdir: ${GIT_DIR}\n` };
    const on = await valueOf(placeFor(contextOf(runWith(OWN_TREE), stood).c)(SAMPLE_SLOT));
    const off = await valueOf(
      placeFor(contextOf(runWith(OWN_TREE), stood, 'worker', false).c)(SAMPLE_SLOT),
    );
    expect(on?.confine).toBe(true);
    expect(off).toStrictEqual({ ...on, confine: false });
    expect(off?.root).toBe(TREE);
    expect(sampleConfig().sandboxWorkOrders).toBe(false);
    const room = contextOf(runWith(null), {}, 'worker', false);
    expect((await valueOf(placeFor(room.c)(SAMPLE_SLOT)))?.confine).toBe(false);
    for (const role of ['sweep', 'watch', 'polish', 'heal'] as const) {
      const job = contextOf(runWith(null), {}, role, true);
      expect((await valueOf(placeFor(job.c)(SAMPLE_SLOT)))?.confine).toBe(false);
    }
  });

  it('[ADPL-11] placeOfFacts gives confine true unless it is told otherwise (valid)', () => {
    expect(placeOfFacts(FACTS, undefined)).toMatchObject({ kind: 'ok', place: { confine: true } });
    expect(placeOfFacts(FACTS, undefined, false)).toMatchObject({
      kind: 'ok',
      place: { confine: false },
    });
  });
});
