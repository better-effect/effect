import { ok, op, run, scope } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { fakeGit } from '@better-effect/zf-testkit';
import { pruneLeftovers } from '../src/leftover.ts';
import type { LeftoverScope } from '../src/leftover.ts';
import { roomPathOf } from '../src/room.ts';
import { pruneRooms } from '../src/room-prune.ts';
import { pruneScratches } from '../src/scratch-prune.ts';
import type { RunStanding } from '../src/standing.ts';
import { boundOf, boundedTidy } from '../src/tidy-bound.ts';
import type { TidyNote } from '../src/tidy-note.ts';

const ROOT = '/main/.worktrees';
const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const RUN_2 = 'octo/mbp/mbp-worker-2@20261221T110000Z';
const HEAD = 'a'.repeat(40);
const FOREVER = Number.POSITIVE_INFINITY;

function scopeOf(notes: TidyNote[], badRun?: string): LeftoverScope {
  return {
    owner: 'octo/mbp/',
    instance: 'inst-a',
    lock: serialLock(),
    note: (note) => notes.push(note),
    standing: (runID): Op<RunStanding> =>
      op('standing')(async () => {
        if (runID === badRun) await Promise.reject(new Error('the mark broke'));
        return Promise.resolve<RunStanding>('ended');
      }),
  };
}

function gitOf(paths: readonly string[]): ReturnType<typeof fakeGit> {
  return fakeGit({
    worktrees: paths.map((path) => ({ path, head: HEAD, branch: undefined })),
    marks: Object.fromEntries(paths.map((path, at) => [path, at === 0 ? RUN : RUN_2])),
    instances: Object.fromEntries(paths.map((path) => [path, 'inst-a'])),
  });
}

function removed(git: ReturnType<typeof fakeGit>): readonly unknown[] {
  return git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args[0]);
}

type Input = ReturnType<typeof inputOf>;

const PRUNES = [
  {
    name: 'issue worktrees',
    paths: [`${ROOT}/red-12`, `${ROOT}/red-13`],
    prune: async (git: GitPort, leftovers: LeftoverScope, input: Input) =>
      run(pruneLeftovers(git, leftovers, input)),
  },
  {
    name: 'rooms',
    paths: [roomPathOf('/main', '.worktrees', RUN), roomPathOf('/main', '.worktrees', RUN_2)],
    prune: async (git: GitPort, leftovers: LeftoverScope, input: Input) =>
      run(pruneRooms(git, leftovers, input)),
  },
  {
    name: 'scratch worktrees',
    paths: [`${ROOT}/scratch/one/red-12-scratch`, `${ROOT}/scratch/two/red-13-scratch`],
    prune: async (git: GitPort, leftovers: LeftoverScope, input: Input) =>
      run(pruneScratches(git, leftovers, input)),
  },
] as const;

function inputOf(bound = boundOf(FOREVER, () => 0)) {
  return {
    root: ROOT,
    keep: new Set<string>(),
    bound,
    legacyRoot: '/main/.git/scratch',
    sinkOf: () => ({
      fileOf: () => async () => Promise.resolve(ok(undefined)),
      seal: () => async () => Promise.resolve(ok(false)),
      discard: () => async () => Promise.resolve(ok(undefined)),
    }),
  };
}

describe('bound of a cleanup pass: unit tests generated from this BDD description: Given a pass over worktrees with a time bound, When the time is over, Then the first worktree still gets its look and the others are named as skipped (WTBD-01), one worktree whose look breaks is kept with its reason and the others are judged (WTBD-02, WTBD-04), with no bound the work is unchanged (WTBD-03), and a stop of the runner still stops the pass (WTBD-05)', () => {
  it('[WTBD-01] after the end only the first look is allowed, and the rest is named (valid)', () => {
    const bound = boundOf(10, () => 10);
    expect(['a', 'b', 'c'].map((path) => bound.skips(path))).toStrictEqual([false, true, true]);
    expect([...bound.skipped()]).toStrictEqual(['b', 'c']);
    const open = boundOf(10, () => 9);
    expect(['a', 'b'].map((path) => open.skips(path))).toStrictEqual([false, false]);
    expect([...open.skipped()]).toStrictEqual([]);
  });

  it('[WTBD-02] a look that fails is noted as kept-unread with its reason (invalid)', async () => {
    const notes: TidyNote[] = [];
    const broken = op('broken')(async () => Promise.reject<undefined>(new Error('no index')));
    const bound = boundOf(FOREVER, () => 0);
    const done = await run(boundedTidy(scopeOf(notes), '/w/red-1', bound, broken));
    expect(done).toStrictEqual(ok(undefined));
    expect(notes).toMatchObject([
      { path: '/w/red-1', outcome: 'kept-unread', why: 'Error: no index' },
    ]);
  });

  it('[WTBD-03] with no bound the work is given back as it is (valid)', () => {
    const work = op('work')(async () => Promise.resolve(1));
    expect(boundedTidy({}, '/w/red-1', undefined, work)).toBe(work);
  });

  it.each(PRUNES)(
    '[WTBD-04] among $name one that breaks stays with its reason and the next one goes, and a pass out of time leaves the next one (exceptional)',
    async ({ paths: [bad, good], prune }) => {
      const notes: TidyNote[] = [];
      const git = gitOf([bad, good]);
      expect((await prune(git, scopeOf(notes, RUN), inputOf())).kind).toBe('ok');
      expect(removed(git)).toStrictEqual([good]);
      expect(notes).toContainEqual(
        expect.objectContaining({
          path: bad,
          outcome: 'kept-unread',
          why: 'Error: the mark broke',
        }),
      );
      const late = gitOf([bad, good]);
      const over = boundOf(0, () => 1);
      expect((await prune(late, scopeOf([]), inputOf(over))).kind).toBe('ok');
      expect(removed(late)).toStrictEqual([bad]);
      expect([...over.skipped()]).toStrictEqual([good]);
    },
  );

  it('[WTBD-05] a stop ends the pass as aborted and is not noted as a bad worktree (exceptional)', async () => {
    const notes: TidyNote[] = [];
    const began = Promise.withResolvers<undefined>();
    const work = op('stopped')(async (ctx) => {
      began.resolve(undefined);
      await ctx.sleep(60_000);
      return undefined;
    });
    const bound = boundOf(FOREVER, () => 0);
    const tidy = boundedTidy(scopeOf(notes), '/w/red-1', bound, work);
    const kinds: string[] = [];
    await run(
      scope<undefined, never, object>(async (tasks) => {
        const pass = tasks.spawn(tidy);
        await began.promise;
        pass.abort('stop resume');
        kinds.push((await pass.done).kind);
        return undefined;
      }),
    );
    expect(kinds).toStrictEqual(['aborted']);
    expect(notes).toStrictEqual([]);
  });
});
