import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import type { WorktreeEntry } from '@better-effect/zf-ports';
import { fakeGit, fakeLog, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { isTidyCandidate } from '@better-effect/zf-worktrees';
import type { MergedRule, RunStanding } from '@better-effect/zf-worktrees';
import { DAY_MS } from '../src/housekeeping.ts';
import type { StartPruneInput } from '../src/wiring-leftovers.ts';
import { newCleanupMemory, worktreeCleanupOf } from '../src/worktree-cleanup.ts';
import type { CleanupReport } from '../src/worktree-cleanup.ts';
import { recentPaths, tidyPass } from '../src/worktree-tidy.ts';
import { done } from './support/quiet-steps.ts';

const ROOT = '/main/.worktrees';
const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const LIVE_RUN = 'octo/mbp/mbp-worker-2@20261222T100000Z';
const INSTANCE = 'inst-a';
const HEAD = 'a'.repeat(40);
const HOUR = 3_600_000;
const NOW = 100 * DAY_MS;
const OLD = 2 * HOUR;
const EMPTY = `${ROOT}/red-10`;
const DIRTY = `${ROOT}/red-11`;
const UNPUSHED = `${ROOT}/red-12`;
const FOREIGN = `${ROOT}/red-13`;
const LIVE = `${ROOT}/red-14`;
const BUSY = `${ROOT}/red-15`;
const YOUNG = `${ROOT}/red-16`;
const SCRATCH = `${ROOT}/scratch/octo-mbp-mbp-worker-1@20261221T100000Z/red-20-scratch`;
const CHANGED = `${ROOT}/scratch/octo-mbp-mbp-worker-1@20261221T100000Z/red-21-scratch`;
const SLOT_ROOM = `${ROOT}/scratch/slot-mbp-worker-1/room`;
const ALL = [
  EMPTY,
  DIRTY,
  UNPUSHED,
  FOREIGN,
  LIVE,
  BUSY,
  YOUNG,
  SCRATCH,
  CHANGED,
  SLOT_ROOM,
] as const;

const MARKS: Readonly<Record<string, string>> = {
  [FOREIGN]: 'someone/else/w@20261221T100000Z',
  [LIVE]: LIVE_RUN,
};

type Git = ReturnType<typeof fakeGit>;

function entriesOf(paths: readonly string[]): readonly WorktreeEntry[] {
  return paths.map((path) => ({
    path,
    head: HEAD,
    branch: path === UNPUSHED ? 'issue-7' : undefined,
  }));
}

function gitOf(paths: readonly string[], patch: Parameters<typeof fakeGit>[0] = {}): Git {
  return fakeGit({
    worktrees: entriesOf(paths),
    marks: Object.fromEntries(paths.map((path) => [path, MARKS[path] ?? RUN])),
    instances: Object.fromEntries(paths.map((path) => [path, INSTANCE])),
    statuses: { [DIRTY]: ['?? work.txt'], [CHANGED]: ['?? m.txt'] },
    processes: { [BUSY]: [{ pid: 9, command: 'vim notes.md' }] },
    ranges: Object.fromEntries(
      paths.map((path) => [`${path} origin/main..HEAD`, path === UNPUSHED ? 2 : 0]),
    ),
    ...patch,
  });
}

function standing(runID: string): Op<RunStanding> {
  return op('standing')(async () =>
    Promise.resolve<RunStanding>(runID === LIVE_RUN ? 'live' : 'ended'),
  );
}

function liveState(): DirectorState {
  const worktree = {
    path: LIVE,
    name: 'red-14',
    branch: 'issue-14',
    detached: false,
    scratch: false,
    madeByThisRun: true,
  };
  return sampleState({ slots: [sampleSlot({ run: sampleRun({ runId: LIVE_RUN, worktree }) })] });
}

function baseOf(git: Git, state: DirectorState = sampleState({ slots: [] })): StartPruneInput {
  return {
    git,
    lock: serialLock(),
    log: fakeLog(),
    state,
    instance: INSTANCE,
    standing,
    root: ROOT,
    legacyRoot: '/main/.git/scratch',
    lockLight: true,
    sinkOf: () => ({
      fileOf: () => done(undefined),
      seal: () => done(false),
      discard: () => done(undefined),
    }),
  };
}

function recentOf(ages: Readonly<Record<string, number>> = {}) {
  return {
    roots: [ROOT],
    scratchMarks: ['/scratch/'],
    scratchKeepDays: 7,
    modifiedAt: (path: string) =>
      done<number | undefined>(NOW - (ages[path] ?? (path === YOUNG ? HOUR / 2 : OLD))),
    now: NOW,
  };
}

async function reportOf(
  git: Git,
  paths: readonly string[],
  input: {
    readonly state?: DirectorState;
    readonly ages?: Readonly<Record<string, number>>;
    readonly merged?: MergedRule;
  } = {},
): Promise<CleanupReport | undefined> {
  const step = worktreeCleanupOf(
    {
      log: fakeLog(),
      entries: () => done(entriesOf(paths)),
      isCandidate: () => true,
      tidy: ({ entries, skip, note }) =>
        tidyPass(
          {
            ...baseOf(git, input.state),
            note,
            ...(input.merged === undefined ? {} : { merged: input.merged }),
          },
          { entries, skip, recent: recentOf(input.ages) },
        ),
      writeList: () => done(undefined),
      listFile: '/home/kept.txt',
      admins: () => done(new Map<string, string>()),
      foreign: () => done<string | undefined>(undefined),
      fingerprint: () => done<string | undefined>(undefined),
      live: () => new Set<string>(),
    },
    newCleanupMemory(),
  );
  const result = await run(step({ now: NOW, limit: 50 }));
  return result.kind === 'ok' ? result.value : undefined;
}

function removals(git: Git): readonly unknown[] {
  return git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}

function scans(git: Git, method: 'workedFolders' | 'processesIn'): number {
  return git.calls.filter((call) => call.method === method).length;
}

describe('worktree tidy pass: unit tests generated from this BDD description: Given worktrees of ended runs in the clone, some empty, some with work, some foreign, live, busy or young, When one cleanup pass judges them, Then the merged and empty worktree goes with a plain remove, also when it is a scratch worktree of two hours, and each other one stays with a count of its own: changes, commits on no remote branch, another owner, a live run, a process, a young worktree, a scratch worktree with young changes and the room of a slot (ADWT-200 to ADWT-203), the pass scans the processes once and once more before each removal, a scan that fails falls back to a scan for each worktree, and a worktree that the pass was not given is never removed (ADWT-204 to ADWT-206), and a worktree whose work is merged goes and is counted in removedMerged too (ADWT-207), and a pool room, the tree of the code check and the worktree of a parked run stay (ADWT-208)', () => {
  it('[ADWT-200] the empty worktree and the empty scratch worktree of an ended run go, with a plain remove (valid)', async () => {
    const git = gitOf(ALL);
    const report = await reportOf(git, ALL, { state: liveState() });
    expect(removals(git)).toStrictEqual([
      [EMPTY, false],
      [SCRATCH, false],
    ]);
    expect(report).toMatchObject({ removed: 2, removedWorktrees: 1, removedScratch: 1 });
  });

  it('[ADWT-201] each worktree that stays has a count of its own and none is left without a verdict (invalid)', async () => {
    const report = await reportOf(gitOf(ALL), ALL, { state: liveState() });
    expect(report).toMatchObject({
      examined: ALL.length,
      keptDirty: 1,
      keptUnpushed: 1,
      keptNotOwned: 1,
      keptInUse: 2,
      keptRecent: 2,
      keptChanges: 1,
      keptUnread: 0,
      notJudged: 0,
      needPerson: 3,
    });
  });

  it('[ADWT-207] a worktree with merged work goes and is counted in removed and in removedMerged, an empty one only in removed, and without the rule it stays as unpushed (valid, invalid)', async () => {
    const pullOf: MergedRule['pullOf'] = () =>
      done({ kind: 'merged', number: 9, mergedAt: '2026-12-20T10:00:00Z' });
    const paths = [EMPTY, UNPUSHED];
    const main = 'b'.repeat(40);
    const seen = {
      remote: { 'origin/main': main },
      mergeBases: { [`${UNPUSHED}|${main}`]: 'c'.repeat(40) },
    };
    const git = gitOf(paths, seen);
    expect(await reportOf(git, paths, { merged: { pullOf } })).toMatchObject({
      removed: 2,
      removedMerged: 1,
      keptUnpushed: 0,
    });
    const kept = await reportOf(gitOf(paths, seen), paths);
    expect(kept).toMatchObject({ removed: 1, removedMerged: 0, keptUnpushed: 1 });
  });

  it.each([
    ['a live run', LIVE, 'keptInUse'],
    ['a process', BUSY, 'keptInUse'],
    ['changes', DIRTY, 'keptDirty'],
    ['unpushed commits', UNPUSHED, 'keptUnpushed'],
    ['another owner', FOREIGN, 'keptNotOwned'],
    ['a young worktree', YOUNG, 'keptRecent'],
  ] as const)('[ADWT-202] %s keeps the worktree alone too (invalid)', async (_, path, count) => {
    const git = gitOf([path]);
    const report = await reportOf(git, [path]);
    expect(report?.[count]).toBe(1);
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADWT-203] the empty room of a slot stays for the next order until the keep days are over (valid)', async () => {
    const young = gitOf([SLOT_ROOM]);
    const kept = await reportOf(young, [SLOT_ROOM], { ages: { [SLOT_ROOM]: 6 * DAY_MS } });
    expect(kept).toMatchObject({ keptRecent: 1, removed: 0 });
    const old = gitOf([SLOT_ROOM]);
    const gone = await reportOf(old, [SLOT_ROOM], { ages: { [SLOT_ROOM]: 8 * DAY_MS } });
    expect(gone).toMatchObject({ keptRecent: 0, removed: 1 });
  });

  it('[ADWT-204] a pass scans the processes once, and once more right before each removal (valid)', async () => {
    const many = Array.from({ length: 6 }, (_, at) => `${ROOT}/red-${String(30 + at)}`);
    const git = gitOf([...many, DIRTY, UNPUSHED]);
    await reportOf(git, [...many, DIRTY, UNPUSHED]);
    expect(scans(git, 'workedFolders')).toBe(1);
    expect(scans(git, 'processesIn')).toBe(many.length);
    expect(removals(git)).toHaveLength(many.length);
  });

  it('[ADWT-205] a scan of the pass that fails falls back to a scan for each worktree and removes no busy one (exceptional)', async () => {
    const git = gitOf([EMPTY, BUSY]);
    git.failNext('workedFolders', 'lsof: broken');
    const report = await reportOf(git, [EMPTY, BUSY]);
    expect(report).toMatchObject({ removed: 1, keptInUse: 1 });
    expect(removals(git)).toStrictEqual([[EMPTY, false]]);
  });

  it('[ADWT-206] a worktree that was made after the list of the pass is never judged and never removed by it (exceptional)', async () => {
    const late = `${ROOT}/red-99`;
    const git = gitOf([EMPTY, late]);
    await reportOf(git, [EMPTY]);
    expect(removals(git)).toStrictEqual([[EMPTY, false]]);
    expect(git.calls.map((call) => call.method)).not.toContain('worktrees');
  });

  it('[ADWT-208] a room of the pool, the tree of the check of new code and the worktree of a parked run never go (invalid)', async () => {
    const pool = `${ROOT}/scratch/pool/room-20261221T100000Z`;
    const check = `${ROOT}/self-update-check`;
    const shape = { root: ROOT, legacyRoot: '/main/.git/scratch' };
    const listed = entriesOf([pool, check]);
    expect(listed.filter((entry) => isTidyCandidate(shape, entry))).toStrictEqual([]);
    const paths = [pool, check, LIVE];
    const git = gitOf(paths, { marks: { [pool]: RUN, [check]: RUN, [LIVE]: RUN } });
    const state = liveState();
    const slots = state.slots.map((slot) => ({ ...slot, phase: 'finishing' as const }));
    await reportOf(git, paths, { state: { ...state, slots } });
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADWT-209] recentPaths names only the young worktrees, and an age that cannot be read is not young (valid, exceptional)', async () => {
    const many = Array.from({ length: 120 }, (_, at) => `${ROOT}/red-${String(200 + at)}`);
    const read = recentOf();
    const rule = {
      ...read,
      modifiedAt: (path: string) =>
        path === EMPTY ? done<number | undefined>(undefined) : read.modifiedAt(path),
    };
    const found = await run(recentPaths(rule, [...many, EMPTY, YOUNG]));
    expect(found.kind === 'ok' ? [...found.value] : undefined).toStrictEqual([YOUNG]);
  });
});
