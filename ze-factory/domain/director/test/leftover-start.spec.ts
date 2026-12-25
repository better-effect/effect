import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import {
  FAKE_SHA,
  fakeGit,
  fakeLog,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { AsidePrune, RunStanding } from '@better-effect/zf-worktrees';
import { pruneAtStart } from '../src/wiring-leftovers.ts';

const ROOT = '/main/.worktrees';
const MINE = 'octo/mbp/mbp-worker-1@20261217T090000Z';
const OTHER = 'someone/else/slot@20261217T090000Z';
const INSTANCE = 'inst-a';
const LIVE = `${ROOT}/green-7`;

function worldOf(
  trees: readonly {
    readonly name: string;
    readonly mark: string | undefined;
    readonly commits: number;
    readonly instance?: string;
  }[],
  extra: Parameters<typeof fakeGit>[0] = {},
): ReturnType<typeof fakeGit> {
  const at = (name: string): string => `${ROOT}/${name}`;
  return fakeGit({
    ...extra,
    worktrees: trees.map((tree) => ({
      path: at(tree.name),
      head: 'c'.repeat(40),
      branch: undefined,
    })),
    instances: Object.fromEntries(
      trees.flatMap((tree) =>
        tree.mark === undefined ? [] : [[at(tree.name), tree.instance ?? INSTANCE]],
      ),
    ),
    marks: Object.fromEntries(
      trees.flatMap((tree) => (tree.mark === undefined ? [] : [[at(tree.name), tree.mark]])),
    ),
    ranges: Object.fromEntries(
      trees.map((tree) => [`${at(tree.name)} origin/main..HEAD`, tree.commits]),
    ),
  });
}

function standingOf(of: Readonly<Record<string, RunStanding>>): (runID: string) => Op<RunStanding> {
  return (runID) => op('standing')(async () => Promise.resolve<RunStanding>(of[runID] ?? 'ended'));
}

async function start(
  git: ReturnType<typeof fakeGit>,
  live: string | undefined,
  standing: Readonly<Record<string, RunStanding>> = {},
  saved: { runID: string; name: string }[] = [],
  patchAt: string | null = '/runs/a.patch',
  aside?: AsidePrune,
): Promise<ReturnType<typeof fakeLog>> {
  const log = fakeLog();
  const worktree =
    live === undefined
      ? null
      : {
          path: live,
          name: 'green-7',
          branch: 'issue-7',
          detached: false,
          scratch: false,
          madeByThisRun: true,
        };
  await run(
    pruneAtStart({
      git,
      lock: serialLock(),
      log,
      instance: INSTANCE,
      standing: standingOf(standing),
      state: sampleState({ slots: [sampleSlot({ run: sampleRun({ worktree }) })] }),
      root: ROOT,
      legacyRoot: '/main/.git/ai-sdlc-scratchpad',
      ...(aside === undefined ? {} : { aside }),
      sinkOf: (runID) => ({
        fileOf: (name) =>
          op('file-of')(async () => {
            saved.push({ runID, name });
            return Promise.resolve(patchAt ?? undefined);
          }),
        seal: () => op('seal')(async () => Promise.resolve(true)),
        discard: () => op('discard')(async () => Promise.resolve()),
      }),
    }),
  );
  return log;
}

describe('start prune: unit tests generated from this BDD description: Given the leftover worktrees of earlier runs and the state of the director, When the runner starts, Then each owned leftover that holds nothing and belongs to no live run is removed and logged once, and a leftover with work, a worktree of a live run, a worktree of another person and a git error change nothing', () => {
  it('[ADLS-01] owned empty leftovers are removed and one event is logged for each removal (valid)', async () => {
    const git = worldOf([
      { name: 'red-935', mark: MINE, commits: 0 },
      { name: 'red-935-2', mark: MINE, commits: 0 },
      { name: 'green-3024', mark: MINE, commits: 0 },
    ]);
    const log = await start(git, undefined);
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([
      [`${ROOT}/red-935`, false],
      [`${ROOT}/red-935-2`, false],
      [`${ROOT}/green-3024`, false],
    ]);
    expect(log.events).toStrictEqual(
      ['red-935', 'red-935-2', 'green-3024'].map((name) => ({
        event: 'leftover-worktree-removed',
        detail: {
          path: `${ROOT}/${name}`,
          name,
          why: 'it holds no commit and no change of its own',
        },
      })),
    );
  });

  it('[ADLS-02] a leftover with work, the worktree of a live run and a worktree of another person stay (invalid)', async () => {
    const git = worldOf([
      { name: 'red-3441', mark: MINE, commits: 2 },
      { name: 'green-7', mark: MINE, commits: 0 },
      { name: 'red-3059-5', mark: OTHER, commits: 0 },
      { name: 'red-882-w14', mark: undefined, commits: 0 },
      { name: 'green-1158-2', mark: undefined, commits: 0 },
    ]);
    const log = await start(git, LIVE);
    expect(git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(log.events).toStrictEqual([]);
  });

  it('[ADLS-03] a git error while a leftover is inspected removes nothing, and the other leftovers are still pruned (exceptional)', async () => {
    const git = worldOf([
      { name: 'red-935', mark: MINE, commits: 0 },
      { name: 'red-3024', mark: MINE, commits: 0 },
    ]);
    git.failNext('status', 'fatal: cannot read the tree');
    const log = await start(git, undefined);
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[`${ROOT}/red-3024`, false]]);
    expect(log.events).toHaveLength(1);
  });

  it('[ADLS-04] the start prune of another runner instance removes nothing of this one: same login and machine, an empty review worktree of a live run, and an old format mark all stay (invalid)', async () => {
    const git = worldOf([
      { name: 'code-review-31', mark: MINE, commits: 0, instance: 'inst-b' },
      { name: 'red-935', mark: MINE, commits: 0, instance: 'inst-b' },
    ]);
    const log = await start(git, undefined);
    expect(git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(log.events).toStrictEqual([]);
  });

  it('[ADLS-05] an own instance leftover whose run the state still holds live, or whose end is not known, stays, and one with a known end goes (invalid, valid)', async () => {
    const live = 'octo/mbp/mbp-worker-2@20261217T090000Z';
    const unknown = 'octo/mbp/mbp-worker-3@20261217T090000Z';
    const git = worldOf([
      { name: 'code-review-31', mark: live, commits: 0 },
      { name: 'green-3024', mark: unknown, commits: 0 },
      { name: 'red-935', mark: MINE, commits: 0 },
    ]);
    const log = await start(git, undefined, { [live]: 'live', [unknown]: 'unknown' });
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[`${ROOT}/red-935`, false]]);
    expect(log.events).toHaveLength(1);
  });

  it('[ADLS-06] an owned empty room of an ended run is removed and logged like any leftover, and a room of a live run, of another runner or of another person, and a room that holds changes stay (valid, invalid)', async () => {
    const ended = 'octo/mbp/mbp-worker-1@20261218T090000Z';
    const live = 'octo/mbp/mbp-worker-2@20261218T090000Z';
    const git = worldOf([
      { name: 'red-935', mark: MINE, commits: 0 },
      { name: `scratch/${ended.replaceAll('/', '-')}/room`, mark: ended, commits: 0 },
      { name: `scratch/${live.replaceAll('/', '-')}/room`, mark: live, commits: 0 },
      { name: 'scratch/other-inst/room', mark: MINE, commits: 0, instance: 'inst-b' },
      { name: 'scratch/someone/room', mark: OTHER, commits: 0 },
      { name: 'scratch/with-work/room', mark: MINE, commits: 1 },
    ]);
    const log = await start(git, undefined, { [live]: 'live' });
    const roomOfEnded = `${ROOT}/scratch/${ended.replaceAll('/', '-')}/room`;
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([
      [`${ROOT}/red-935`, false],
      [roomOfEnded, false],
    ]);
    expect(log.events.at(-1)).toStrictEqual({
      event: 'leftover-worktree-removed',
      detail: {
        path: roomOfEnded,
        name: 'room',
        why: 'it holds no commit and no change of its own',
      },
    });
    expect(log.events).toHaveLength(2);
  });

  it('[ADLS-07] an owned clean scratch of an ended run is removed with a plain remove and logged, and one with changes is saved for the run of its mark, then removed with force, with a second event naming the patch (valid)', async () => {
    const clean = `scratch/${MINE.replaceAll('/', '-')}/plan-4-scratch`;
    const dirty = `scratch/${MINE.replaceAll('/', '-')}/red-5-scratch`;
    const git = worldOf(
      [
        { name: clean, mark: MINE, commits: 0 },
        { name: dirty, mark: MINE, commits: 0 },
      ],
      { statuses: { [`${ROOT}/${dirty}`]: ['?? x.txt'] } },
    );
    const saved: { runID: string; name: string }[] = [];
    const log = await start(git, undefined, {}, saved);
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([
      [`${ROOT}/${clean}`, false],
      [`${ROOT}/${dirty}`, true],
    ]);
    expect(saved).toStrictEqual([{ runID: MINE, name: 'red-5-scratch' }]);
    expect(log.events).toStrictEqual([
      {
        event: 'leftover-worktree-removed',
        detail: {
          path: `${ROOT}/${clean}`,
          name: 'plan-4-scratch',
          why: 'it holds no commit and no change of its own',
        },
      },
      {
        event: 'leftover-worktree-removed',
        detail: {
          path: `${ROOT}/${dirty}`,
          name: 'red-5-scratch',
          why: 'its changes are saved in /runs/a.patch',
        },
      },
      {
        event: 'scratch-patch-saved',
        detail: { path: `${ROOT}/${dirty}`, patch: '/runs/a.patch', base: FAKE_SHA },
      },
    ]);
  });

  it('[ADLS-08] a scratch of a live run, of another runner or of another person, and a scratch with a process stay and log nothing (invalid)', async () => {
    const live = 'octo/mbp/mbp-worker-2@20261218T090000Z';
    const git = worldOf(
      [
        { name: 'scratch/a/red-5-scratch', mark: live, commits: 0 },
        { name: 'scratch/b/red-5-scratch', mark: MINE, commits: 0, instance: 'inst-b' },
        { name: 'scratch/c/red-5-scratch', mark: OTHER, commits: 0 },
        { name: 'scratch/d/red-5-scratch', mark: MINE, commits: 0 },
      ],
      { processes: { [`${ROOT}/scratch/d/red-5-scratch`]: [{ pid: 3, command: 'node x.js' }] } },
    );
    const log = await start(git, undefined, { [live]: 'live' });
    expect(git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(log.events).toStrictEqual([]);
  });

  it('[ADLS-10] a leftover that was set aside is removed and logged with its patch only when the prune gets the rule for it (valid, invalid)', async () => {
    const path = `${ROOT}/red-3441`;
    const sinkOf: AsidePrune['sinkOf'] = () => ({
      fileOf: () => op('file-of')(async () => Promise.resolve('/runs/c.patch')),
      seal: () => op('seal')(async () => Promise.resolve(true)),
      discard: () => op('discard')(async () => Promise.resolve()),
    });
    const write: AsidePrune['write'] = () => op('write')(async () => Promise.resolve(true));
    const events = async (aside?: AsidePrune): Promise<readonly unknown[]> => {
      const git = worldOf([{ name: 'red-3441', mark: MINE, commits: 2 }], {
        gitFiles: { [`${path}::set-aside`]: '2026-12-17T09:00:00.000Z\nit diverged\n' },
        remote: { 'origin/main': FAKE_SHA },
        diff: '+own\n',
      });
      return (await start(git, undefined, {}, [], null, aside)).events;
    };
    expect(await events()).toStrictEqual([]);
    expect(await events({ before: Number.MAX_SAFE_INTEGER, sinkOf, write })).toStrictEqual([
      {
        event: 'leftover-worktree-removed',
        detail: {
          path,
          name: 'red-3441',
          why: 'it was set aside, and its work is saved in /runs/c.patch',
        },
      },
    ]);
  });

  it('[ADLS-09] a scratch with changes whose patch cannot be saved stays and one event tells why, and nothing is forced (exceptional)', async () => {
    const dirty = 'scratch/x/red-5-scratch';
    const git = worldOf([{ name: dirty, mark: MINE, commits: 0 }], {
      statuses: { [`${ROOT}/${dirty}`]: ['?? x.txt'] },
    });
    const log = await start(git, undefined, {}, [], null);
    expect(git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(log.events).toStrictEqual([
      {
        event: 'scratch-kept',
        detail: {
          path: `${ROOT}/${dirty}`,
          reason: `no place for the patch of ${ROOT}/${dirty} is known`,
        },
      },
    ]);
  });
});
