import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { homeOf, jobFolderOf, jobsRootOf, serialLock } from '@better-effect/zf-model';
import type { RunRecord, SlotRole } from '@better-effect/zf-model';
import { roomPathOf, scratchRootOf, slotRoomPathOf } from '@better-effect/zf-worktrees';
import type { GitSeed } from '@better-effect/zf-testkit';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { instanceOf } from '../src/wiring-leftovers.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { editableTreeOf } from '@better-effect/zf-sessions';
import { placeFor, placeOfFacts, replyPlaceOf } from '../src/wiring-place.ts';
import type { PlaceFacts } from '../src/wiring-place.ts';
import { testDeps, testHeavy } from './support/context.ts';

const MAIN = 'a'.repeat(40);
const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;
const TREE = `${SAMPLE_MAIN_CLONE}/.worktrees/issue-3562`;
const GIT_DIR = `${COMMON_DIR}/worktrees/issue-3562`;
const GUARDED = ['commondir', 'gitdir', 'config.worktree', 'config'].map(
  (name) => `${GIT_DIR}/${name}`,
);
const ROOM_GIT = `${COMMON_DIR}/worktrees/room`;
const GUARDED_ROOM = ['commondir', 'gitdir', 'config.worktree', 'config'].map(
  (name) => `${ROOM_GIT}/${name}`,
);
const FACTS: PlaceFacts = {
  mainClone: SAMPLE_MAIN_CLONE,
  commonDir: COMMON_DIR,
  nxCache: `${SAMPLE_MAIN_CLONE}/.nx/cache`,
  runDir: `${COMMON_DIR}/scratch/run-1`,
  scratchRoot: `${COMMON_DIR}/scratch/run-1.d`,
  jobsRoot: '/home/octo/.better-effect/agent-director/jobs',
  privateRoot: '/home/octo/.better-effect/agent-director/runs-private',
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
  git: GitSeed = { remote: { 'origin/main': MAIN } },
) {
  const base = testDeps({
    git: { commonDir: COMMON_DIR, ...git },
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

describe('wiring place: unit tests generated from this BDD description: Given a slot with a run, When the director builds the place of the harness, Then the root is the worktree of the run or a room that the director makes for an order with no worktree, the writable set is exactly the worktree, the run folder, the objects, refs and logs of the common git directory, the own git directory that the main clone lists for the worktree, the nx cache and the scratch root, or for a room the run folder, the nx cache and the scratch root, and the place is refused with a log event when a path is relative, when the git directory cannot be read or is not the one that the main clone lists, when a confined place has no git directory to guard, when the writable set holds the main clone or the common git directory, or when the room cannot be made, and the flag confine is true only for a worker order when the config sandboxWorkOrders is true, and a worker order with a work order digest gets the text reply place, in which the worktree of a red or green run is writable and no longer read only, with its .git file read only, while every other text reply order keeps the worktree read only (ADPL-25 to ADPL-29), and the private job folder of the runner is below no writable folder, else the place is refused (ADPL-37, ADPL-38)', () => {
  it('[ADPL-01] a worktree order gets the exact writable set of the worktree, never the main clone and never the whole common git directory (valid)', async () => {
    const { c } = contextOf(runWith(OWN_TREE));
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
      readOnly: GUARDED,
    });
    expect(place?.writable).not.toContain(SAMPLE_MAIN_CLONE);
    expect(place?.writable).not.toContain(COMMON_DIR);
  });

  it('[ADPL-02] a worker order with no worktree gets the room of its slot that the director makes once, with the run folder, the nx cache and the scratch root as writable set (valid)', async () => {
    const { c, base } = contextOf(runWith(null));
    const room = slotRoomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, SAMPLE_SLOT);
    const first = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect([...c.memory.heldRuns]).toStrictEqual([sampleRun().runId]);
    expect(first).toStrictEqual({
      root: room,
      writable: [
        room,
        sampleRun().runDir,
        path.join(c.plan.mainClone, c.plan.config.nxCacheFolder),
        scratchRootOf(c.plan.mainClone, c.plan.config.worktreesFolder, sampleRun().runId),
      ],
      confine: true,
      readOnly: GUARDED_ROOM,
    });
    expect(base.log.events.find((event) => event.event === 'room-ready')?.detail).toStrictEqual({
      path: room,
      how: 'made',
      reused: false,
      prepared: false,
    });
    const second = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(second?.root).toBe(room);
    expect(base.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(1);
    expect(base.log.events.filter((event) => event.event === 'room-ready')).toHaveLength(1);
  });

  it('[ADPL-03] a git directory that the main clone lists but that is not directly under the worktrees folder of the common git directory refuses the place (invalid)', async () => {
    const { c, base } = contextOf(runWith(OWN_TREE), {}, 'worker', true, {
      remote: { 'origin/main': MAIN },
      admins: { [TREE]: `${SAMPLE_MAIN_CLONE}/.worktrees/.git/worktrees/issue-3562` },
    });
    expect(await valueOf(placeFor(c)(SAMPLE_SLOT))).toBeUndefined();
    expect(base.log.events.find((event) => event.event === 'place-refused')).toMatchObject({
      slot: SAMPLE_SLOT,
      detail: {
        reason: `the git directory ${SAMPLE_MAIN_CLONE}/.worktrees/.git/worktrees/issue-3562 is not directly under ${COMMON_DIR}/worktrees`,
      },
    });
  });

  it('[ADPL-04] a worktree whose git directory the main clone does not list, or whose lookup fails, refuses the place, and a forged .git file is never read (invalid, exceptional)', async () => {
    const missing = contextOf(
      runWith(OWN_TREE),
      { [`${TREE}/.git`]: `gitdir: ${GIT_DIR}\n` },
      'worker',
      true,
      {
        remote: { 'origin/main': MAIN },
        admins: { [TREE]: null },
      },
    );
    expect(await valueOf(placeFor(missing.c)(SAMPLE_SLOT))).toBeUndefined();
    expect(
      missing.base.log.events.find((event) => event.event === 'place-refused')?.detail,
    ).toStrictEqual({ reason: `the git directory of ${TREE} cannot be read` });
    const broken = contextOf(runWith(OWN_TREE));
    broken.base.git.failNext('adminDir', 'cannot list');
    expect(await valueOf(placeFor(broken.c)(SAMPLE_SLOT))).toBeUndefined();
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

  it('[ADPL-08] a job order whose run room path is held by another run refuses the place with the reason of the room (invalid)', async () => {
    const { c, base } = contextOf(runWith(null), {}, 'sweep');
    const room = roomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, sampleRun().runId);
    await valueOf(base.git.addWorktree({ kind: 'detached', path: room, commitish: 'origin/main' }));
    await valueOf(base.git.markWorktree(room, 'another-run', 'other-instance'));
    expect(await valueOf(placeFor(c)(SAMPLE_SLOT))).toBeUndefined();
    const refused = base.log.events.find((event) => event.event === 'place-refused');
    expect(refused?.detail).toStrictEqual({
      reason: `room: the mark of the room ${room} is "another-run", not this run`,
    });
  });

  it('[ADPL-15] a worker order after an earlier order of the same slot uses the kept room of the slot again: no add, a mark with the new run, and an event that says reused (valid)', async () => {
    const { c, base } = contextOf(runWith(null));
    const room = slotRoomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, SAMPLE_SLOT);
    await valueOf(base.git.addWorktree({ kind: 'detached', path: room, commitish: 'origin/main' }));
    await valueOf(base.git.markWorktree(room, 'older-run', instanceOf(c)));
    const place = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(place?.root).toBe(room);
    expect(base.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(1);
    expect(
      base.git.calls.filter((call) => call.method === 'markWorktree').at(-1)?.args,
    ).toStrictEqual([room, sampleRun().runId, instanceOf(c)]);
    expect(base.log.events.find((event) => event.event === 'room-ready')?.detail).toStrictEqual({
      path: room,
      how: 'reused',
      reused: true,
      prepared: false,
    });
  });

  it('[ADPL-30] a worker order after a merge uses the kept room of the slot at an older main again: a checkout of main in place, no add, no remove, and an event that says moved and reused (valid)', async () => {
    const { c, base } = contextOf(runWith(null));
    const room = slotRoomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, SAMPLE_SLOT);
    await valueOf(
      base.git.addWorktree({ kind: 'detached', path: room, commitish: 'b'.repeat(40) }),
    );
    await valueOf(base.git.markWorktree(room, 'older-run', instanceOf(c)));
    const place = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(place?.root).toBe(room);
    expect(base.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(1);
    expect(base.git.calls.filter((call) => call.method === 'removeWorktree')).toHaveLength(0);
    expect(base.git.calls.filter((call) => call.method === 'checkoutDetached')).toHaveLength(1);
    expect(base.log.events.find((event) => event.event === 'room-ready')?.detail).toStrictEqual({
      path: room,
      how: 'moved',
      reused: true,
      prepared: false,
    });
  });

  it('[ADPL-16] a kept room of the slot that holds a change is not reused: the order gets the room of its own run and a room-kept event names the reason (invalid)', async () => {
    const sample = sampleRun();
    const slotRoom = slotRoomPathOf(SAMPLE_MAIN_CLONE, '.worktrees', SAMPLE_SLOT);
    const { c, base } = contextOf(runWith(null), {}, 'worker', true, {
      remote: { 'origin/main': MAIN },
      statuses: { [slotRoom]: [' M AGENTS.md'] },
    });
    await valueOf(
      base.git.addWorktree({ kind: 'detached', path: slotRoom, commitish: 'origin/main' }),
    );
    await valueOf(base.git.markWorktree(slotRoom, 'older-run', instanceOf(c)));
    const own = roomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, sample.runId);
    expect((await valueOf(placeFor(c)(SAMPLE_SLOT)))?.root).toBe(own);
    expect(base.log.events.find((event) => event.event === 'room-kept')?.detail).toStrictEqual({
      path: slotRoom,
      reason: `the room ${slotRoom} holds 1 changed paths; the room ${slotRoom} is not of an ended run of this runner`,
    });
    expect(base.git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([]);
  });

  it('[ADPL-09] a plan scratch worktree under the scratch root is the root of its own order with the same writable rules (valid)', async () => {
    const scratch = `${scratchRootOf(SAMPLE_MAIN_CLONE, '.worktrees', sampleRun().runId)}/red-review-7`;
    const { c } = contextOf(runWith({ ...OWN_TREE, path: scratch, scratch: true }));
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

  it('[RSM-58] a writable folder that holds the private run folders, or lies in them, refuses the place (valid, invalid)', () => {
    const { privateRoot } = FACTS;
    expect(placeOfFacts(FACTS, undefined).kind).toBe('ok');
    for (const folder of [path.dirname(privateRoot), privateRoot, `${privateRoot}/octo/mbp/w@1`]) {
      expect(placeOfFacts({ ...FACTS, runDir: folder }, undefined)).toStrictEqual({
        kind: 'refused',
        why: `the writable folder ${folder} shares files with the private run folders ${privateRoot}`,
      });
    }
  });

  it('[ADPL-13] the git directory that the main clone lists for the worktree must be directly under the worktrees folder of the common git directory (valid, invalid)', async () => {
    const good = contextOf(runWith(OWN_TREE));
    const place = await valueOf(placeFor(good.c)(SAMPLE_SLOT));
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
      const refused = contextOf(runWith(OWN_TREE), {}, 'worker', true, {
        remote: { 'origin/main': MAIN },
        admins: { [TREE]: dir },
      });
      expect(await valueOf(placeFor(refused.c)(SAMPLE_SLOT))).toBeUndefined();
      expect(refused.base.log.events.some((event) => event.event === 'place-refused')).toBe(true);
    }
  });

  it('[ADPL-10] a job order of every job role gets the same writable set with confine false, and a worker order gets confine true (valid, invalid)', async () => {
    for (const role of ['sweep', 'watch', 'polish', 'heal', 'triage'] as const) {
      const job = contextOf(runWith(null), {}, role);
      const place = await valueOf(placeFor(job.c)(SAMPLE_SLOT));
      const worker = contextOf(runWith(null));
      const expected = await valueOf(placeFor(worker.c)(SAMPLE_SLOT));
      const own = roomPathOf(
        job.c.plan.mainClone,
        job.c.plan.config.worktreesFolder,
        sampleRun().runId,
      );
      expect(place).toStrictEqual({
        root: own,
        writable: [own, ...(expected?.writable.slice(1) ?? [])],
        confine: false,
      });
      expect(expected?.confine).toBe(true);
    }
    const tree = contextOf(runWith(OWN_TREE), {}, 'sweep');
    expect((await valueOf(placeFor(tree.c)(SAMPLE_SLOT)))?.confine).toBe(false);
  });

  it('[ADPL-14] with the config sandboxWorkOrders off or missing, a worker order gets confine false and keeps its root and writable folders; a job order stays confine false when it is on (valid, invalid)', async () => {
    const on = await valueOf(placeFor(contextOf(runWith(OWN_TREE)).c)(SAMPLE_SLOT));
    const off = await valueOf(
      placeFor(contextOf(runWith(OWN_TREE), {}, 'worker', false).c)(SAMPLE_SLOT),
    );
    expect(on?.confine).toBe(true);
    expect(off).toStrictEqual({ root: on?.root, writable: on?.writable, confine: false });
    expect(off?.root).toBe(TREE);
    expect(sampleConfig().sandboxWorkOrders).toBe(false);
    const room = contextOf(runWith(null), {}, 'worker', false);
    expect((await valueOf(placeFor(room.c)(SAMPLE_SLOT)))?.confine).toBe(false);
    for (const role of ['sweep', 'watch', 'polish', 'heal', 'triage'] as const) {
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

  it('[ADPL-17] a confined place carries the four guarded git files of the git directory of the worktree as read-only paths, for a worktree and for a room, both taken from the git directory that the main clone lists (valid)', async () => {
    const tree = contextOf(runWith(OWN_TREE));
    expect((await valueOf(placeFor(tree.c)(SAMPLE_SLOT)))?.readOnly).toStrictEqual(GUARDED);
    const { c } = contextOf(runWith(null));
    const room = slotRoomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, SAMPLE_SLOT);
    const kept = contextOf(runWith(null), { [`${room}/.git`]: 'gitdir: /forged/place\n' });
    expect((await valueOf(placeFor(kept.c)(SAMPLE_SLOT)))?.readOnly).toStrictEqual(GUARDED_ROOM);
    expect(placeOfFacts(FACTS, undefined)).toMatchObject({
      kind: 'ok',
      place: { readOnly: GUARDED },
    });
  });

  it('[ADPL-18] a path with a quote, a star, a question mark, a bracket or a line break refuses the place with the reason and a place-refused event (invalid)', async () => {
    for (const bad of ['r"un', 'r*un', 'r?un', 'r[un', 'r\nun']) {
      const verdict = placeOfFacts({ ...FACTS, runDir: `${COMMON_DIR}/scratch/${bad}` }, undefined);
      expect(verdict).toStrictEqual({
        kind: 'refused',
        why: `the path ${JSON.stringify(`${COMMON_DIR}/scratch/${bad}`)} holds a quote, a star, a question mark, a bracket or a line break`,
      });
    }
    const { c, base } = contextOf(runWith(OWN_TREE));
    const quoted = { ...c, plan: { ...c.plan, mainClone: `${SAMPLE_MAIN_CLONE}"x` } };
    expect(await valueOf(placeFor(quoted)(SAMPLE_SLOT))).toBeUndefined();
    expect(base.log.events.some((event) => event.event === 'place-refused')).toBe(true);
  });

  it('[ADPL-19] a place with confine false carries no read-only paths at all (valid)', () => {
    const verdict = placeOfFacts(FACTS, undefined, false);
    expect(verdict.kind === 'ok' ? Object.keys(verdict.place) : []).toStrictEqual([
      'root',
      'writable',
      'confine',
    ]);
  });

  it('[ADPL-20] a git directory or a common git directory that cannot be read gives no place and no read-only path, a confined room with no git directory to guard gets no place, and an unconfined room still gets its place, unguarded (exceptional)', async () => {
    const unread = contextOf(runWith(OWN_TREE), {}, 'worker', true, {
      remote: { 'origin/main': MAIN },
      admins: { [TREE]: null },
    });
    expect(await valueOf(placeFor(unread.c)(SAMPLE_SLOT))).toBeUndefined();
    expect(placeOfFacts({ ...FACTS, commonDir: '' }, undefined)).toMatchObject({
      kind: 'refused',
    });
    expect(placeOfFacts({ ...FACTS, gitDir: undefined }, undefined)).toMatchObject({
      kind: 'refused',
      why: `the git directory of ${TREE} cannot be read`,
    });
    const roomSeed = { remote: { 'origin/main': MAIN }, admins: { room: null } };
    const room = path.join(
      scratchRootOf(SAMPLE_MAIN_CLONE, '.worktrees', `slot-${SAMPLE_SLOT}`),
      'room',
    );
    const guardless = contextOf(runWith(null), {}, 'worker', true, {
      ...roomSeed,
      admins: { [room]: null },
    });
    expect(await valueOf(placeFor(guardless.c)(SAMPLE_SLOT))).toBeUndefined();
    expect(
      guardless.base.log.events.find((event) => event.event === 'place-refused')?.detail,
    ).toStrictEqual({ reason: `the git directory to guard for ${room} is not known` });
    const open = contextOf(runWith(null), {}, 'worker', false, {
      ...roomSeed,
      admins: { [room]: null },
    });
    const place = await valueOf(placeFor(open.c)(SAMPLE_SLOT));
    expect(place?.confine).toBe(false);
    expect(place !== undefined && 'readOnly' in place).toBe(false);
  });

  it('[ADPL-21] a slot room that stays dirty and cannot be removed is named by one room-kept event for each director run, not for each order, and a new director run names it again (invalid)', async () => {
    const slotRoom = slotRoomPathOf(SAMPLE_MAIN_CLONE, '.worktrees', SAMPLE_SLOT);
    const { c, base } = contextOf(runWith(null), {}, 'worker', true, {
      remote: { 'origin/main': MAIN },
      statuses: { [slotRoom]: [' M AGENTS.md'] },
    });
    await valueOf(
      base.git.addWorktree({ kind: 'detached', path: slotRoom, commitish: 'origin/main' }),
    );
    await valueOf(base.git.markWorktree(slotRoom, 'older-run', instanceOf(c)));
    const place = placeFor(c);
    await valueOf(place(SAMPLE_SLOT));
    await valueOf(place(SAMPLE_SLOT));
    await valueOf(place(SAMPLE_SLOT));
    const kept = () => base.log.events.filter((event) => event.event === 'room-kept');
    expect(kept()).toHaveLength(1);
    expect(kept()[0]?.detail).toStrictEqual({
      path: slotRoom,
      reason: `the room ${slotRoom} holds 1 changed paths; the room ${slotRoom} is not of an ended run of this runner`,
    });
    await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(kept()).toHaveLength(2);
  });

  it('[ADPL-22] a confined place with no git directory to guard is refused by placeOfFacts, and an unconfined one is not (invalid, valid)', () => {
    const room = '/main/.worktrees/scratch/slot-a/room';
    const open = { ...FACTS, worktree: undefined, gitDir: undefined };
    expect(placeOfFacts(open, room)).toStrictEqual({
      kind: 'refused',
      why: `the git directory to guard for ${room} is not known`,
    });
    expect(placeOfFacts(open, room, false)).toMatchObject({ kind: 'ok' });
    expect(placeOfFacts({ ...open, guardDir: ROOM_GIT }, room)).toMatchObject({
      kind: 'ok',
      place: { readOnly: GUARDED_ROOM },
    });
  });

  it('[ADPL-23] a guard folder that is not directly under the worktrees folder of the common git directory refuses the place, as the own git directory does (invalid)', () => {
    const room = '/main/.worktrees/scratch/slot-a/room';
    const open = { ...FACTS, worktree: undefined, gitDir: undefined };
    for (const guardDir of ['/etc', COMMON_DIR, `${COMMON_DIR}/worktrees/a/b`]) {
      expect(placeOfFacts({ ...open, guardDir }, room)).toStrictEqual({
        kind: 'refused',
        why: `the git directory ${guardDir} is not directly under ${COMMON_DIR}/worktrees`,
      });
    }
  });

  it('[ADPL-24] a .git file that a model forged in the room names no git directory for the place, the main clone is asked instead (invalid)', async () => {
    const room = slotRoomPathOf(SAMPLE_MAIN_CLONE, '.worktrees', SAMPLE_SLOT);
    const forged = contextOf(runWith(null), { [`${room}/.git`]: `gitdir: ${COMMON_DIR}\n` });
    const place = await valueOf(placeFor(forged.c)(SAMPLE_SLOT));
    expect(place?.readOnly).toStrictEqual(GUARDED_ROOM);
    expect(
      forged.base.git.calls.some((call) => call.method === 'adminDir' && call.args[0] === room),
    ).toBe(true);
  });

  it('[ADPL-25] a worker order of a code stage with a real worktree gets the worktree as writable and its .git file as read only (valid)', async () => {
    for (const state of ['red', 'green'] as const) {
      const { c } = contextOf(sampleRun({ state, worktree: OWN_TREE, orderDigest: 'digest' }));
      const place = await valueOf(placeFor(c)(SAMPLE_SLOT));
      expect(place).toStrictEqual({
        root: sampleRun().runDir,
        writable: [sampleRun().runDir, TREE],
        readOnly: [SAMPLE_MAIN_CLONE, COMMON_DIR, `${TREE}/.git`],
        confine: true,
        textReply: true,
      });
    }
  });

  it('[ADPL-26] a worker order of another stage keeps the worktree read only and writes only the run folder (invalid)', async () => {
    for (const state of ['plan', 'plan-review', 'code-review'] as const) {
      const { c } = contextOf(sampleRun({ state, worktree: OWN_TREE, orderDigest: 'digest' }));
      const place = await valueOf(placeFor(c)(SAMPLE_SLOT));
      expect(place?.writable).toStrictEqual([sampleRun().runDir]);
      expect(place?.readOnly).toStrictEqual([SAMPLE_MAIN_CLONE, COMMON_DIR]);
      expect(place?.textReply).toBe(true);
    }
  });

  it('[ADPL-27] a code stage with a scratch worktree or with no worktree keeps everything read only (invalid, exceptional)', async () => {
    const scratch = { ...OWN_TREE, scratch: true };
    expect(editableTreeOf(sampleRun({ state: 'green', worktree: scratch }))).toBeUndefined();
    expect(editableTreeOf(sampleRun({ state: 'green', worktree: null }))).toBeUndefined();
    expect(editableTreeOf(sampleRun({ state: 'red', worktree: OWN_TREE }))).toBe(TREE);
    const { c } = contextOf(
      sampleRun({ state: 'green', worktree: scratch, orderDigest: 'digest' }),
    );
    const place = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(place?.writable).toStrictEqual([sampleRun().runDir]);
    expect(place?.readOnly).toStrictEqual([SAMPLE_MAIN_CLONE, COMMON_DIR]);
  });

  it('[ADPL-28] a job order of a code stage gets no text reply place, and a worker order with no work order digest gets the usual place (invalid, valid)', async () => {
    const job = contextOf(
      sampleRun({ state: 'green', worktree: OWN_TREE, orderDigest: 'digest' }),
      {},
      'sweep',
    );
    expect((await valueOf(placeFor(job.c)(SAMPLE_SLOT)))?.textReply).toBeUndefined();
    const plain = contextOf(sampleRun({ state: 'green', worktree: OWN_TREE }));
    const place = await valueOf(placeFor(plain.c)(SAMPLE_SLOT));
    expect(place?.textReply).toBeUndefined();
    expect(place?.root).toBe(TREE);
  });

  it('[ADPL-29] replyPlaceOf lists the editable tree after the run folder and drops it from the read only list, and with no editable tree lists the root there only when the main clone does not hold it (valid)', () => {
    const facts = {
      mainClone: SAMPLE_MAIN_CLONE,
      commonDir: COMMON_DIR,
      runDir: '/run',
      root: TREE,
    };
    expect(replyPlaceOf({ ...facts, editable: TREE })).toStrictEqual({
      root: '/run',
      writable: ['/run', TREE],
      readOnly: [SAMPLE_MAIN_CLONE, COMMON_DIR, `${TREE}/.git`],
      confine: true,
      textReply: true,
    });
    expect(replyPlaceOf({ ...facts, editable: undefined })).toStrictEqual({
      root: '/run',
      writable: ['/run'],
      readOnly: [SAMPLE_MAIN_CLONE, COMMON_DIR],
      confine: true,
      textReply: true,
    });
    const outside = replyPlaceOf({ ...facts, root: '/elsewhere/room', editable: undefined });
    expect(outside.readOnly).toStrictEqual([SAMPLE_MAIN_CLONE, COMMON_DIR, '/elsewhere/room']);
  });

  it('[ADPL-37] the private job folder of the run is below no writable folder of a session, for a worktree order, a room order, a text reply and an order with no write limit (valid)', async () => {
    const digest = 'd'.repeat(64);
    const under = (folder: string, target: string): boolean =>
      `${path.resolve(target)}/`.startsWith(`${path.resolve(folder)}/`);
    for (const record of [
      runWith(OWN_TREE),
      runWith(null),
      sampleRun({ worktree: OWN_TREE, orderDigest: digest }),
    ]) {
      for (const confine of [true, false]) {
        const { c } = contextOf(record, {}, 'worker', confine);
        const place = await valueOf(placeFor(c)(SAMPLE_SLOT));
        const jobs = jobFolderOf(homeOf(c.deps.env, c.deps.host.userHome), record.runId);
        const roots = place === undefined ? [] : [place.root, ...place.writable];
        expect(roots).toContain(record.runDir);
        expect(roots.filter((folder) => under(folder, jobs))).toStrictEqual([]);
      }
    }
  });

  it('[ADPL-38] a writable folder that holds the private job folder, is it, or is inside it refuses the place, also when the home of the runner is inside the worktree (invalid)', () => {
    const jobsRoot = jobsRootOf(`${TREE}/home`);
    expect(placeOfFacts({ ...FACTS, jobsRoot }, undefined)).toStrictEqual({
      kind: 'refused',
      why: `the writable folder ${TREE} shares files with the private job folder ${jobsRoot}`,
    });
    for (const runDir of [FACTS.jobsRoot, `${FACTS.jobsRoot}/octo/mbp/w@1`]) {
      expect(placeOfFacts({ ...FACTS, runDir }, undefined).kind).toBe('refused');
    }
    expect(placeOfFacts({ ...FACTS, runDir: `${FACTS.jobsRoot}-other` }, undefined).kind).toBe(
      'ok',
    );
  });
});
