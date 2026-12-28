import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { isRunID, serialLock, valueOp } from '@better-effect/zf-model';
import type { WorktreeAdd } from '@better-effect/zf-ports';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, scriptedExec, stopper } from '@better-effect/zf-testkit';
import { MANIFEST_PATHS, isAheadMark } from '../src/ahead-text.ts';
import { HOOK_FILE, PREPARE_STEPS } from '../src/prepare.ts';
import { makePoolRoom, poolRoomPathOf, refreshPoolRoom, scanPool } from '../src/room-pool.ts';
import type { PoolRoomInput } from '../src/room-pool.ts';
import {
  GRAPH_FILE,
  NO_INPUTS,
  STEP_PROJECTS,
  isPoolMark,
  parsePoolNote,
  poolInputsOf,
  poolMarkOf,
  poolNoteText,
  readySteps,
} from '../src/room-pool-text.ts';
import type { PoolNote } from '../src/room-pool-text.ts';
import { takePoolRoom } from '../src/room-pool-take.ts';
import type { PoolTaken } from '../src/room-pool-take.ts';
import { MODULES_FILE } from '../src/room-reuse.ts';
import { makeWorktree } from '../src/worktree.ts';

const ROOT = '/main/.worktrees';
const OWNER = 'octo/mbp/';
const MARK = poolMarkOf('octo', 'mbp', Date.UTC(2026, 11, 24, 10, 0, 0));
const PATH = poolRoomPathOf(ROOT, MARK);
const TARGET = `${ROOT}/red-12`;
const SLOT_RUN = 'octo/mbp/hd-worker-1@20261224T110000Z';
const INSTANCE = 'inst-a';
const MAIN = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const AT = '2026-12-24T10:00:00.000Z';
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline';
const NOTE_KEY = `${PATH}::pool-prepared`;
const ALL_STEPS = PREPARE_STEPS.map((step) => step.key);
const NEW_BRANCH: WorktreeAdd = {
  kind: 'new-branch',
  path: TARGET,
  branch: 'issue-12',
  base: 'origin/main',
};

function node(root: string): { readonly data: { readonly root: string } } {
  return { data: { root } };
}

const GRAPH = JSON.stringify({
  nodes: {
    lint: node('packages/lint'),
    core: node('packages/core'),
    kernel: node('packages/kernel'),
    website: node('apps/website'),
    schema: node('packages/schema'),
    'tools-io': node('packages/tools/io'),
    'better-effect': node('.'),
  },
  dependencies: {
    lint: [{ target: 'core' }, { target: 'npm:oxlint' }],
    core: [{ target: 'kernel' }],
    kernel: [],
    schema: [{ target: 'core' }],
  },
});
const FILES = {
  [`${PATH}/${HOOK_FILE}`]: 'hook',
  [`${PATH}/${MODULES_FILE}`]: 'modules',
  [`${PATH}/${GRAPH_FILE}`]: GRAPH,
};

function poolRig(patch: Parameters<typeof fakeGit>[0] = {}, exec = scriptedExec()) {
  const git = fakeGit({ remote: { 'origin/main': MAIN }, ...patch });
  const files = { ...memoryFolder(FILES), list: () => valueOp([]) };
  return { git, files, exec, lock: serialLock() };
}

function standing(note: string | undefined, patch: Parameters<typeof fakeGit>[0] = {}) {
  return poolRig({
    worktrees: [{ path: PATH, head: OLD, branch: undefined }],
    marks: { [PATH]: MARK },
    instances: { [PATH]: INSTANCE },
    ...(note === undefined ? {} : { gitFiles: { [NOTE_KEY]: note } }),
    ...patch,
  });
}

function inputOf(patch: Partial<PoolRoomInput> = {}): PoolRoomInput {
  return {
    path: PATH,
    mark: MARK,
    instance: INSTANCE,
    mainClone: '/main',
    nxCacheFolder: '.nx/cache',
    runDir: '/main/runs/pool',
    signal: stopper().signal,
    times: { stepMs: {}, attempts: 1 },
    at: AT,
    ...patch,
  };
}

async function madeNote(): Promise<PoolNote> {
  const rig = poolRig();
  const out = valueOf(await run(makePoolRoom(rig, inputOf())));
  expect(out.kind).toBe('ready');
  return out.kind === 'ready' ? out.note : { sha: '', at: '', modules: '', ...NO_INPUTS };
}

function methods(rig: { readonly git: ReturnType<typeof fakeGit> }): readonly string[] {
  return rig.git.calls.map((call) => call.method);
}

function commands(exec: ReturnType<typeof scriptedExec>): readonly string[] {
  return exec.calls.map((call) => call.args.join(' '));
}

describe('room pool: unit tests generated from this BDD description: Given a fake git, a scripted exec and a room of the pool with its note, When a room is made, refreshed after main moved, scanned after a restart and taken by a claim, Then the mark of the pool is a run id that no slot and no ahead tree has, the note holds the sha, the modules hash and the input projects of each build step, a changed manifest or lockfile makes every step run again, a change outside the inputs of a build runs nothing, a claim with a ready room makes no worktree and runs no install and no build, a room that changed is refused, a failed switch or move gives the room back, and no call forces, resets, cleans or prunes (ZRP-01 to ZRP-17)', () => {
  it('[ZRP-01] the pool mark is a run id, and a slot run id, an ahead mark and no mark are not pool marks (valid, invalid)', () => {
    expect(MARK).toBe('octo/mbp/pool@20261224T100000Z');
    expect(isRunID(MARK)).toBe(true);
    expect(isPoolMark(MARK)).toBe(true);
    expect(isAheadMark(MARK)).toBe(false);
    for (const mark of [SLOT_RUN, 'octo/mbp/ahead@20261224T100000Z', undefined, '']) {
      expect(isPoolMark(mark)).toBe(false);
    }
    expect(PATH).toBe(`${ROOT}/scratch/pool/room-20261224T100000Z`);
  });

  it('[ZRP-02] the inputs of a build step are the projects of its command and all projects under them, and a graph that cannot be read gives none (valid, exceptional)', () => {
    expect(poolInputsOf(GRAPH).steps).toStrictEqual({
      'build-lint': ['packages/core', 'packages/kernel', 'packages/lint'],
      'sync-website': ['apps/website'],
    });
    expect(poolInputsOf(GRAPH).projects).not.toContain('.');
    for (const text of [undefined, '', '{', '[]', '{"nodes":1,"dependencies":{}}']) {
      expect(poolInputsOf(text)).toStrictEqual(NO_INPUTS);
    }
    for (const [key, projects] of Object.entries(STEP_PROJECTS)) {
      const step = PREPARE_STEPS.find((each) => each.key === key);
      for (const project of projects) expect(step?.args.join(' ')).toContain(project);
    }
  });

  it('[ZRP-03] the note reads back as it was written, and a note with a missing or a wrong field is no note (valid, invalid, exceptional)', () => {
    const note: PoolNote = { sha: MAIN, at: AT, modules: 'm', ...poolInputsOf(GRAPH) };
    expect(parsePoolNote(poolNoteText(note))).toStrictEqual(note);
    for (const patch of [{ sha: '' }, { sha: 1 }, { modules: '' }, { at: null }]) {
      expect(parsePoolNote(JSON.stringify({ ...note, ...patch }))).toBeUndefined();
    }
    for (const patch of [{ projects: 'x' }, { steps: [] }, { steps: { a: [1] } }]) {
      expect(parsePoolNote(JSON.stringify({ ...note, ...patch }))).toBeUndefined();
    }
    for (const text of [undefined, '', 'x', 'null']) expect(parsePoolNote(text)).toBeUndefined();
  });

  it('[ZRP-04] a changed lockfile or manifest makes no step ready (invalid)', () => {
    const inputs = poolInputsOf(GRAPH);
    const nested = MANIFEST_PATHS.filter((form) => form.startsWith('*'));
    expect(nested.length).toBeGreaterThan(0);
    for (const path of [
      ...MANIFEST_PATHS.map((form) => form.replace('*', '')),
      ...nested.map((form) => form.replace('*', 'packages/schema/')),
    ]) {
      expect(readySteps(inputs, ['docs/a.md', path])).toStrictEqual([]);
    }
  });

  it('[ZRP-05] a change outside the inputs keeps every step ready, and a source file of an input project makes only its build run (valid)', () => {
    const inputs = poolInputsOf(GRAPH);
    expect(readySteps(inputs, [])).toStrictEqual(ALL_STEPS);
    const outside = [
      'packages/schema/src/a.ts',
      'packages/tools/io/src/b.ts',
      'packages/kernel/test/c.ts',
      'packages/lint/src/rule.spec.ts',
      '.changeset/warm-cats.md',
      'ai-sdlc/tasks/x.md',
    ];
    expect(readySteps(inputs, outside)).toStrictEqual(ALL_STEPS);
    expect(readySteps(inputs, ['packages/kernel/src/a.ts'])).toStrictEqual([
      'install',
      'sync-website',
      'hooks',
    ]);
    expect(readySteps(inputs, ['apps/website/astro.config.ts'])).toStrictEqual([
      'install',
      'build-lint',
      'hooks',
    ]);
  });

  it('[ZRP-06] a file of no project, and any file when the graph was not read, make both builds run (invalid, exceptional)', () => {
    expect(readySteps(poolInputsOf(GRAPH), ['tsconfig.base.json'])).toStrictEqual([
      'install',
      'hooks',
    ]);
    expect(readySteps(NO_INPUTS, ['packages/schema/src/a.ts'])).toStrictEqual(['install', 'hooks']);
  });

  it('[ZRP-07] a new room is detached at origin/main, has the mark of the pool, runs the four steps and gets its note (valid)', async () => {
    const rig = poolRig();
    const out = valueOf(await run(makePoolRoom(rig, inputOf())));
    expect(out).toMatchObject({ kind: 'ready', ran: 4, note: { sha: MAIN, at: AT } });
    expect(rig.git.calls.find((call) => call.method === 'addWorktree')?.args).toStrictEqual([
      { kind: 'detached', path: PATH, commitish: 'origin/main' },
    ]);
    const scan = { root: ROOT, owner: OWNER, instance: INSTANCE };
    expect(valueOf(await run(scanPool(rig.git, scan)))).toStrictEqual([
      { path: PATH, mark: MARK, inPool: true, note: out.kind === 'ready' ? out.note : undefined },
    ]);
  });

  it('[ZRP-08] a prepare that fails or stops leaves the room with no note, so no claim can take it (invalid)', async () => {
    const failing = poolRig({}, scriptedExec({ [INSTALL]: [1] }));
    expect(valueOf(await run(makePoolRoom(failing, inputOf())))).toMatchObject({ kind: 'failed' });
    const stop = stopper();
    stop.abort();
    const stopped = poolRig();
    const input = inputOf({ signal: stop.signal });
    expect(valueOf(await run(makePoolRoom(stopped, input)))).toStrictEqual({ kind: 'stopped' });
    for (const rig of [failing, stopped]) {
      const text = valueOf(await run(rig.git.readGitFile(PATH, 'pool-prepared')));
      expect(parsePoolNote(text)).toBeUndefined();
    }
  });

  it('[ZRP-09] a refresh moves the room to the new main and runs only the build whose inputs changed (valid)', async () => {
    const note = { ...(await madeNote()), sha: OLD };
    const rig = standing(poolNoteText(note), { changed: ['packages/core/src/a.ts'] });
    const out = valueOf(await run(refreshPoolRoom(rig, inputOf(), { note, main: MAIN })));
    expect(out).toMatchObject({ kind: 'ready', ran: 1, note: { sha: MAIN, at: AT } });
    expect(commands(rig.exec)).toStrictEqual(['nx run-many -t build -p lint,core']);
    expect(methods(rig)).not.toContain('addWorktree');
  });

  it('[ZRP-10] a refresh over a changed lockfile runs every step, and so does a refresh with no note or with a diff that cannot be read (invalid, exceptional)', async () => {
    const note = { ...(await madeNote()), sha: OLD };
    const lock = standing(poolNoteText(note), { changed: ['pnpm-lock.yaml'] });
    await run(refreshPoolRoom(lock, inputOf(), { note, main: MAIN }));
    const bare = standing(undefined);
    await run(refreshPoolRoom(bare, inputOf(), { note: undefined, main: MAIN }));
    const blind = standing(poolNoteText(note));
    blind.git.failNext('changedFiles', 'bad object');
    await run(refreshPoolRoom(blind, inputOf(), { note, main: MAIN }));
    for (const rig of [lock, bare, blind]) expect(rig.exec.calls).toHaveLength(4);
  });

  it('[ZRP-11] a refresh never touches a room with another mark, a process or a changed file (invalid)', async () => {
    const note = { ...(await madeNote()), sha: OLD };
    for (const patch of [
      { marks: { [PATH]: SLOT_RUN } },
      { processes: { [PATH]: [{ pid: 5, command: 'vim' }] } },
      { status: [' M a.ts'] },
    ]) {
      const rig = standing(poolNoteText(note), patch);
      const out = valueOf(await run(refreshPoolRoom(rig, inputOf(), { note, main: MAIN })));
      expect(out.kind).toBe('failed');
      expect(methods(rig)).not.toContain('checkoutDetached');
      expect(rig.exec.calls).toHaveLength(0);
    }
  });

  async function take(
    patch: Parameters<typeof fakeGit>[0] = {},
    add: WorktreeAdd = NEW_BRANCH,
    failing?: 'checkoutBranch' | 'moveWorktree' | 'markWorktree',
  ): Promise<{ readonly out: PoolTaken; readonly rig: ReturnType<typeof poolRig> }> {
    const note = { ...(await madeNote()), sha: OLD };
    const rig = standing(poolNoteText(note), patch);
    if (failing !== undefined) rig.git.failNext(failing, `${failing} broke`);
    const input = { path: PATH, mark: MARK, instance: INSTANCE, note, built: [], add };
    return { out: valueOf(await run(takePoolRoom(rig, { ...input, runId: SLOT_RUN }))), rig };
  }

  it('[ZRP-12] a take moves the room to the path of the claim, stands it on the branch of the claim and writes the run id last (valid)', async () => {
    const { out, rig } = await take();
    expect(out).toStrictEqual({ kind: 'taken' });
    expect(valueOf(await run(rig.git.worktrees()))).toStrictEqual([
      { path: TARGET, head: MAIN, branch: 'issue-12' },
    ]);
    expect(valueOf(await run(rig.git.readWorktreeMark(TARGET)))).toBe(SLOT_RUN);
    const order = methods(rig).filter((name) => /checkout|move|markWorktree/u.test(name));
    expect(order).toStrictEqual(['moveWorktree', 'checkoutBranch', 'markWorktree']);
    for (const word of ['addWorktree', 'removeWorktree', 'restorePaths']) {
      expect(methods(rig)).not.toContain(word);
    }
  });

  it('[ZRP-13] a take for a review stands detached at the head of the pull request, and a head that cannot be resolved gives the room back (valid, invalid)', async () => {
    const head = 'd'.repeat(40);
    const seed = { remote: { 'origin/main': MAIN, [head]: head } };
    const review: WorktreeAdd = { kind: 'detached', path: TARGET, commitish: head };
    const { out, rig } = await take(seed, review);
    expect(out.kind).toBe('taken');
    expect(valueOf(await run(rig.git.worktrees()))).toStrictEqual([
      { path: TARGET, head, branch: undefined },
    ]);
    const lost = await take({}, { ...review, commitish: 'origin/gone' });
    expect(lost.out).toStrictEqual({
      kind: 'returned',
      why: 'origin/gone cannot be resolved',
    });
  });

  it('[ZRP-14] a failed switch and a failed move put the room back at its path and its sha, leave the mark of the pool and make no branch, so that a plain add of the same branch still works (invalid)', async () => {
    for (const failing of ['checkoutBranch', 'moveWorktree'] as const) {
      const { out, rig } = await take({}, NEW_BRANCH, failing);
      expect(out).toStrictEqual({ kind: 'returned', why: `${failing} broke` });
      expect(valueOf(await run(rig.git.worktrees()))).toStrictEqual([
        { path: PATH, head: OLD, branch: undefined },
      ]);
      expect(valueOf(await run(rig.git.readWorktreeMark(PATH)))).toBe(MARK);
      expect((await run(rig.git.addWorktree(NEW_BRANCH))).kind).toBe('ok');
    }
  });

  it('[ZRP-15] a room that a run owns, that moved, holds a change or a process, or lost its modules is refused with no change to it (invalid)', async () => {
    for (const patch of [
      { marks: { [PATH]: SLOT_RUN } },
      { instances: { [PATH]: 'inst-b' } },
      { worktrees: [{ path: PATH, head: MAIN, branch: undefined }] },
      { worktrees: [{ path: PATH, head: OLD, branch: 'issue-3' }] },
      { worktrees: [] },
      { status: ['?? a.ts'] },
      { processes: { [PATH]: [{ pid: 5, command: 'vim' }] } },
    ]) {
      const { out, rig } = await take(patch);
      expect(out).toMatchObject({ kind: 'refused', path: PATH });
      expect(methods(rig).filter((name) => /checkout|move|mark/u.test(name))).toStrictEqual([]);
    }
    const note = { ...(await madeNote()), sha: OLD, modules: 'other' };
    const rig = standing(poolNoteText(note));
    const input = { path: PATH, mark: MARK, instance: INSTANCE, note, add: NEW_BRANCH };
    const all = { ...input, built: [], runId: SLOT_RUN };
    expect(valueOf(await run(takePoolRoom(rig, all)))).toMatchObject({ kind: 'refused' });
    const whole = { ...all, note: { ...note, modules: (await madeNote()).modules }, built: ['x'] };
    expect(valueOf(await run(takePoolRoom(rig, whole)))).toMatchObject({
      why: 'a built file is missing',
    });
  });

  it('[ZRP-16] a mark that cannot be written refuses the room at its new path, so that the pool can remove it there (exceptional)', async () => {
    const { out } = await take({}, NEW_BRANCH, 'markWorktree');
    expect(out).toStrictEqual({ kind: 'refused', why: 'markWorktree broke', path: TARGET });
  });

  it('[ZRP-17] the claim of a worktree uses the room when the pool gives one, and adds a worktree when the pool gives none (valid, invalid)', async () => {
    const note = await madeNote();
    const plan = {
      kind: 'add',
      row: 3,
      name: 'red-12',
      add: NEW_BRANCH,
      fastForward: undefined,
      fetch: undefined,
      expectHead: undefined,
      detached: false,
      branch: 'issue-12',
      note: undefined,
    } as const;
    for (const given of [note, undefined]) {
      const rig = poolRig();
      const asks: unknown[] = [];
      const made = valueOf(
        await run(
          makeWorktree(rig.git, rig.lock, {
            plan,
            runId: SLOT_RUN,
            instance: INSTANCE,
            scratch: false,
            takeRoom: (ask) => {
              asks.push(ask);
              return valueOp(given);
            },
            record: () => valueOp(undefined),
          }),
        ),
      );
      expect(asks).toStrictEqual([{ add: NEW_BRANCH, runId: SLOT_RUN, instance: INSTANCE }]);
      expect(made.kind === 'made' ? made.room : 'failed').toStrictEqual(given);
      expect(methods(rig).includes('addWorktree')).toBe(given === undefined);
    }
  });
});
