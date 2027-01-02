import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { earlierOwnerOf, pruneEarlier } from '../src/leftover-earlier.ts';
import type { EarlierEnd } from '../src/leftover-earlier.ts';
import type { RemoveScope } from '../src/leftover-remove.ts';
import type { RunStanding } from '../src/standing.ts';
import { boundOf } from '../src/tidy-bound.ts';
import type { TidyBound } from '../src/tidy-bound.ts';
import type { TidyNote } from '../src/tidy-note.ts';

type Git = ReturnType<typeof fakeGit>;
type Seed = NonNullable<Parameters<typeof fakeGit>[0]>;

const ROOT = '/main/.worktrees';
const OWNER = 'octo/new-mac/';
const EARLIER = 'octo/mac/';
const RUN = `${EARLIER}w-1@20261221T100000Z`;
const PATH = `${ROOT}/red-12`;
const ROOM = `${ROOT}/scratch/octo-mac-w-1@20261221T100000Z/room`;
const SCRATCH = `${ROOT}/scratch/octo-mac-w-1@20261221T100000Z/red-12-scratch`;

const answer = <A>(value: A): Op<A> => op('answer')(async () => Promise.resolve(value));

function world(patch: Seed = {}, path = PATH, mark = RUN): Git {
  return fakeGit({
    worktrees: [{ path, head: 'a'.repeat(40), branch: path === PATH ? 'issue-12' : undefined }],
    marks: { [path]: mark },
    instances: { [path]: 'inst-old' },
    ranges: { [`${path} origin/main..HEAD`]: 0 },
    ...patch,
  });
}

interface Seen {
  readonly notes: TidyNote[];
  readonly end: EarlierEnd;
}

async function pruned(
  git: Git,
  input: {
    readonly standing?: RunStanding;
    readonly quiet?: boolean;
    readonly keep?: readonly string[];
    readonly scope?: Partial<RemoveScope>;
    readonly bound?: TidyBound;
  } = {},
): Promise<Seen> {
  const notes: TidyNote[] = [];
  const scope: RemoveScope = {
    owner: OWNER,
    instance: 'inst-new',
    standing: () => answer(input.standing ?? 'ended'),
    lock: serialLock(),
    lockLight: true,
    note: (note) => notes.push(note),
    ...input.scope,
  };
  const end = valueOf(
    await run(
      pruneEarlier(git, scope, {
        root: ROOT,
        legacyRoot: '/main/.git/scratch',
        keep: new Set(input.keep),
        bound: input.bound,
        rule: { isQuiet: (owner) => answer(owner === EARLIER && (input.quiet ?? true)) },
      }),
    ),
  );
  return { notes, end };
}

const removals = (git: Git): readonly unknown[] =>
  git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
const outcomesOf = (seen: Seen): readonly string[] => seen.notes.map((note) => note.outcome);

describe('leftovers of an earlier name: unit tests generated from this BDD description: Given a worktree whose mark names an earlier login or machine name of this clone, When the cleanup judges it, Then it goes only when the name is quiet, its run has ended, no process works in it, and it holds no commit, no change and no ignored work file, it goes by the plain remove, and each other one stays with its reason', () => {
  it('[ELN-01] an empty worktree, room and scratch of a quiet earlier name with an ended run go by the plain remove (valid)', async () => {
    for (const path of [PATH, ROOM, SCRATCH]) {
      const git = world({}, path);
      const seen = await pruned(git);
      expect(seen.end.pruned.map((each) => each.path)).toStrictEqual([path]);
      expect(seen.end.judged).toStrictEqual([path]);
      expect(removals(git)).toStrictEqual([[path, false]]);
      expect(seen.notes).toStrictEqual([]);
    }
  });

  it('[ELN-02] a commit on no remote branch keeps it, also when the merged rule of the scope could let it go (invalid)', async () => {
    const main = 'b'.repeat(40);
    const git = world({
      ranges: { [`${PATH} origin/main..HEAD`]: 2 },
      remote: { 'origin/main': main },
      mergeBases: { [`${PATH}|${main}`]: 'c'.repeat(40) },
    });
    const seen = await pruned(git, {
      scope: {
        merged: { pullOf: () => answer({ kind: 'merged', number: 1, mergedAt: '2026-12-22' }) },
      },
    });
    expect(seen.notes).toMatchObject([
      { outcome: 'kept-unpushed', why: '2 commits are on no remote branch' },
    ]);
    expect(seen.end).toStrictEqual({ judged: [PATH], pruned: [] });
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ELN-03] a changed file, an ignored work file, a nested repository, a hidden edit and an operation in progress each keep it, and no patch is written, also in a scratch place (invalid)', async () => {
    const seeds = (path: string): readonly Seed[] => [
      { statuses: { [path]: [' M a.ts'] } },
      { ignored: { [path]: ['notes.txt'] } },
      { nested: { [path]: ['sub/.git'] } },
      { tags: 'h a.ts\0' },
      { operations: { [path]: 'MERGE_HEAD' } },
    ];
    for (const path of [PATH, SCRATCH]) {
      for (const seed of seeds(path)) {
        const git = world(seed, path);
        const seen = await pruned(git);
        expect(outcomesOf(seen)).toStrictEqual(['kept-dirty']);
        expect(removals(git)).toStrictEqual([]);
        expect(git.calls.map((call) => call.method)).not.toContain('writePatch');
      }
    }
  });

  it('[ELN-04] a process in it keeps it, a build daemon of its own does not, and a worktree with work costs no scan of the processes (invalid)', async () => {
    const busy = world({ processes: { [PATH]: [{ pid: 7, command: 'vim a.ts' }] } });
    expect(outcomesOf(await pruned(busy))).toStrictEqual(['kept-in-use']);
    expect(removals(busy)).toStrictEqual([]);
    const dirty = world({ statuses: { [PATH]: [' M a.ts'] } });
    await pruned(dirty);
    expect(dirty.calls.map((call) => call.method)).not.toContain('processesIn');
    const daemon = `node ${PATH}/node_modules/nx/dist/src/daemon/server/start.js`;
    const built = world({ processes: { [PATH]: [{ pid: 7, command: daemon }] } });
    await pruned(built);
    expect(removals(built)).toHaveLength(1);
  });

  it('[ELN-05] a name that is not quiet, a run that is live or not known to have ended, a kept path, a mark of our own name, a broken mark and a mark with no instance are not judged here (near miss)', async () => {
    const none: EarlierEnd = { judged: [], pruned: [] };
    const git = world();
    const others: Git[] = [];
    const marked = (patch: Seed, mark = RUN): Git => {
      const made = world(patch, PATH, mark);
      others.push(made);
      return made;
    };
    expect((await pruned(git, { quiet: false })).end).toStrictEqual(none);
    expect((await pruned(git, { standing: 'unknown' })).end).toStrictEqual(none);
    expect((await pruned(git, { standing: 'live' })).end).toStrictEqual(none);
    expect((await pruned(git, { keep: [PATH] })).end).toStrictEqual(none);
    for (const mark of [
      `${OWNER}w-1@20261221T100000Z`,
      'octo/mac',
      'octo/mac/w-1@soon',
      '../x/w@20261221T100000Z',
    ])
      expect((await pruned(marked({}, mark))).end).toStrictEqual(none);
    expect((await pruned(marked({ instances: {} }))).end).toStrictEqual(none);
    expect([git, ...others].flatMap(removals)).toStrictEqual([]);
  });

  it('[ELN-06] a development worktree with an earlier mark is not judged (near miss)', async () => {
    const git = world({}, `${ROOT}/my-feature`);
    expect((await pruned(git)).end.judged).toStrictEqual([]);
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ELN-07] a read that fails never removes, and the worktree is unread or left to the owner check (exceptional)', async () => {
    for (const method of ['readWorktreeMark', 'readWorktreeInstance'] as const) {
      const git = world();
      git.failNext(method, 'boom');
      expect((await pruned(git)).end.judged).toStrictEqual([]);
      expect(removals(git)).toStrictEqual([]);
    }
    for (const method of ['processesIn', 'status', 'ignored', 'countCommits', 'head'] as const) {
      const git = world();
      git.failNext(method, 'boom');
      expect(outcomesOf(await pruned(git))).toStrictEqual(['kept-unread']);
      expect(removals(git)).toStrictEqual([]);
    }
    const git = world();
    git.failNext('removeWorktree', 'fatal: contains modified or untracked files');
    const seen = await pruned(git);
    expect(outcomesOf(seen)).toStrictEqual(['kept-unread']);
    expect(seen.end.pruned).toStrictEqual([]);
  });

  it('[ELN-08] the earlier name of a mark is its login and machine, and our own name, no name and a text that is no run id give none (valid, invalid)', () => {
    expect(earlierOwnerOf(OWNER, RUN)).toBe(EARLIER);
    expect(earlierOwnerOf(OWNER, `${OWNER}w-1@20261221T100000Z`)).toBeUndefined();
    expect(earlierOwnerOf('', RUN)).toBeUndefined();
    expect(earlierOwnerOf(OWNER, undefined)).toBeUndefined();
    expect(earlierOwnerOf(OWNER, 'octo/mac/w-1')).toBeUndefined();
  });

  it('[ELN-09] a pass whose time is over starts no look at the next worktree, says so to the bound, and gives it no note (exceptional)', async () => {
    const second = `${ROOT}/red-13`;
    const git = fakeGit({
      worktrees: [PATH, second].map((path) => ({ path, head: 'a'.repeat(40), branch: undefined })),
      marks: { [PATH]: RUN, [second]: RUN },
      instances: { [PATH]: 'inst-old', [second]: 'inst-old' },
      ranges: { [`${PATH} origin/main..HEAD`]: 0, [`${second} origin/main..HEAD`]: 0 },
    });
    const bound = boundOf(0, () => 1);
    const seen = await pruned(git, { bound });
    expect(removals(git)).toStrictEqual([[PATH, false]]);
    expect([...bound.skipped()]).toStrictEqual([second]);
    expect(seen.end.judged).toStrictEqual([PATH, second]);
    expect(seen.notes).toStrictEqual([]);
  });

  it('[ELN-10] a commit that comes between the first look and the look before the removal keeps it, also when the merged rule of the scope could let it go (invalid)', async () => {
    const main = 'b'.repeat(40);
    const calm = world({
      remote: { 'origin/main': main },
      mergeBases: { [`${PATH}|${main}`]: 'c'.repeat(40) },
    });
    let counts = 0;
    let asked = 0;
    const git: Git = {
      ...calm,
      countCommits: () => {
        counts += 1;
        return answer(counts === 1 ? 0 : 2);
      },
    };
    const seen = await pruned(git, {
      scope: {
        merged: {
          pullOf: () => {
            asked += 1;
            return answer({ kind: 'merged', number: 1, mergedAt: '2026-12-22' });
          },
        },
      },
    });
    expect(counts).toBeGreaterThan(1);
    expect(asked).toBe(0);
    expect(removals(calm)).toStrictEqual([]);
    expect(seen.end).toStrictEqual({ judged: [PATH], pruned: [] });
    expect(outcomesOf(seen)).toStrictEqual(['kept-unread']);
  });
});
