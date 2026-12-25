import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { ASIDE_FILE, asideAt, setAside } from '../src/leftover-aside.ts';
import { pruneLeftovers } from '../src/leftover.ts';
import type { LeftoverScope } from '../src/leftover.ts';
import type { RunStanding } from '../src/standing.ts';
import type { TidyNote } from '../src/tidy-note.ts';
import type { Pruned, WorktreeFacts } from '../src/worktree-plan.ts';
import { readWorktreeFacts } from '../src/worktree.ts';

const ROOT = '/main/.worktrees';
const PATH = `${ROOT}/red-12`;
const RUN = 'octo/mbp/mbp-worker-1@20261218T090000Z';
const HEAD = 'c'.repeat(40);
const REMOTE = 'e'.repeat(40);
const MARK = `${PATH}::${ASIDE_FILE}`;
const SET_AT = Date.parse('2026-12-20T00:00:00.000Z');
const OLD = '2026-12-20T00:00:00.000Z\nit diverged\n';
const PATCH = 'diff --git a/a.ts b/a.ts\n+own\n';

function world(patch: Parameters<typeof fakeGit>[0] = {}): FakeGit {
  return fakeGit({
    head: HEAD,
    worktrees: [{ path: PATH, head: HEAD, branch: undefined }],
    marks: { [PATH]: RUN },
    instances: { [PATH]: 'inst-a' },
    remote: { 'issue-12': REMOTE, 'origin/issue-12': REMOTE },
    ranges: {
      [`${PATH} origin/main..HEAD`]: 2,
      [`${PATH} origin/issue-12..HEAD`]: 2,
      [`${PATH} HEAD..origin/issue-12`]: 3,
    },
    gitFiles: { [MARK]: OLD },
    diff: PATCH,
    ...patch,
  });
}

function scopeOf(notes: TidyNote[] = []): LeftoverScope {
  return {
    owner: 'octo/mbp/',
    instance: 'inst-a',
    standing: (): Op<RunStanding> => op('standing')(async () => Promise.resolve('ended')),
    lock: serialLock(),
    note: (note) => notes.push(note),
  };
}

interface Swept {
  readonly pruned: readonly Pruned[];
  readonly notes: readonly TidyNote[];
  readonly written: ReadonlyMap<string, string>;
  readonly bases: readonly string[];
}

async function swept(
  git: FakeGit,
  over: { readonly before?: number; readonly writes?: boolean; readonly place?: string } = {},
): Promise<Swept> {
  const { before = SET_AT + 1, writes = true, place = '/runs/r' } = over;
  const notes: TidyNote[] = [];
  const written = new Map<string, string>();
  const bases: string[] = [];
  const aside = {
    before,
    sinkOf: () => ({
      fileOf: (name: string) =>
        op('file-of')(async () =>
          Promise.resolve(place === '' ? undefined : `${place}/${name}.patch`),
        ),
      seal: (input: { readonly base: string }) =>
        op('seal')(async () => {
          bases.push(input.base);
          return Promise.resolve(true);
        }),
      discard: () => op('discard')(async () => Promise.resolve()),
    }),
    write: (file: string, text: string) =>
      op('write')(async () => {
        if (writes) written.set(file, text);
        return Promise.resolve(writes);
      }),
  };
  const pruned = valueOf(
    await run(pruneLeftovers(git, scopeOf(notes), { root: ROOT, keep: new Set(), aside })),
  );
  return { pruned, notes, written, bases };
}

async function factsOf(git: FakeGit): Promise<WorktreeFacts> {
  return valueOf(
    await run(
      readWorktreeFacts(git, memoryFolder(), {
        mainClone: '/main',
        root: ROOT,
        state: 'red',
        issue: 12,
        branch: 'issue-12',
        pull: undefined,
        continues: undefined,
        leftovers: scopeOf(),
      }),
    ),
  );
}

function removals(git: FakeGit): readonly unknown[] {
  return git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}

describe('leftover set aside: unit tests generated from this BDD description: Given a leftover that a run set aside because it cannot be pushed, When a later run looks for a leftover or the housekeeping cleans up, Then the mark in the git folder of the worktree keeps every later run away from it, the housekeeping removes it after the keep time and only after its commits and its changes are saved as patches, and each doubt keeps it on the disk', () => {
  it('[LSA-01] the mark holds the time and the reason in the git folder, no mark gives no time, and a time that cannot be read counts as old (valid, exceptional)', async () => {
    const git = world({ gitFiles: {} });
    expect(valueOf(await run(asideAt(git, PATH)))).toBeUndefined();
    valueOf(await run(setAside(git, PATH, 'it diverged')));
    expect(git.calls.at(-1)?.args.slice(0, 2)).toStrictEqual([PATH, ASIDE_FILE]);
    expect(valueOf(await run(asideAt(git, PATH)))).toBeGreaterThan(SET_AT);
    const garbled = world({ gitFiles: { [MARK]: 'x' } });
    expect(valueOf(await run(asideAt(garbled, PATH)))).toBe(0);
    git.failNext('readGitFile', 'fatal: broken');
    expect(valueOf(await run(asideAt(git, PATH)))).toBeUndefined();
  });

  it('[LSA-02] a later run never takes a leftover that was set aside, also when its merge has no conflict now, and its name stays taken (invalid, valid)', async () => {
    const aside = await factsOf(world());
    expect(aside.resumed).toBeUndefined();
    expect(aside.taken.has('red-12')).toBe(true);
    expect((await factsOf(world({ gitFiles: {} }))).resumed?.path).toBe(PATH);
  });

  it('[LSA-03] after the keep time the commits are saved as a patch with their range, then the clean worktree is removed with no force (valid)', async () => {
    const git = world();
    const end = await swept(git);
    const file = '/runs/r/red-12-commits.patch';
    expect(end.pruned).toStrictEqual([
      { path: PATH, name: 'red-12', why: `it was set aside, and its work is saved in ${file}` },
    ]);
    expect([...end.written]).toStrictEqual([[file, PATCH]]);
    expect(end.bases).toStrictEqual([`${REMOTE}...${HEAD}`]);
    expect(removals(git)).toStrictEqual([[PATH, false]]);
  });

  it('[LSA-04] a set-aside worktree with changed files is removed after both patches are saved (valid)', async () => {
    const git = world({ status: [' M x.txt'] });
    const end = await swept(git);
    expect(end.pruned[0]?.why).toContain('red-12-commits.patch and /runs/r/red-12.patch');
    expect(removals(git)).toStrictEqual([[PATH, true]]);
  });

  it('[LSA-05] a leftover inside the keep time, one with no mark and one with a process stay (invalid)', async () => {
    const busy = { [PATH]: [{ pid: 9, command: 'vim a.ts' }] };
    for (const [git, before] of [
      [world(), SET_AT],
      [world({ gitFiles: {} }), SET_AT + 1],
      [world({ processes: busy }), SET_AT + 1],
    ] as const) {
      const end = await swept(git, { before });
      expect(end.pruned).toStrictEqual([]);
      expect(end.written.size).toBe(0);
      expect(removals(git)).toStrictEqual([]);
    }
  });

  it('[LSA-06] work that no patch can hold and a patch that is not written keep the worktree and say why (invalid, exceptional)', async () => {
    const cases = [
      [world({ ignored: { [PATH]: ['notes.md'] } }), {}, 'ignored work files'],
      [world({ diff: 'Binary files a/x.png and b/x.png differ\n' }), {}, 'cannot hold'],
      [world(), { writes: false }, 'was not saved'],
      [world(), { place: '' }, 'no place for the patch'],
      [world({ nested: { [PATH]: ['inner/.git'] } }), {}, 'a path named .git'],
    ] as const;
    for (const [git, over, why] of cases) {
      const end = await swept(git, over);
      expect(end.pruned).toStrictEqual([]);
      expect(end.notes.at(-1)?.why).toContain(why);
      expect(removals(git)).toStrictEqual([]);
    }
  });

  it('[LSA-07] each git call that fails keeps the worktree (exceptional)', async () => {
    for (const method of ['diff', 'revParse', 'removeWorktree'] as const) {
      const git = world();
      git.failNext(method, 'fatal: broken');
      const end = await swept(git);
      expect(end.pruned, method).toStrictEqual([]);
      expect(end.notes.at(-1)?.outcome, method).toBe('kept-dirty');
    }
  });
});
