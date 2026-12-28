import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeLog } from '@better-effect/zf-testkit';
import type { TidyNote } from '@better-effect/zf-worktrees';
import { cleanupCausesOf } from '../src/cleanup-causes.ts';
import { newCleanupMemory, worktreeCleanupOf } from '../src/worktree-cleanup.ts';
import { done } from './support/quiet-steps.ts';

const NONE = Object.freeze({ keptRecent: 0, waiting: 0, live: 0 });
const noteOf = (path: string, outcome: TidyNote['outcome'], why: string): TidyNote => ({
  path,
  name: path,
  outcome,
  why,
});
const knownOf = (...notes: readonly TidyNote[]): ReadonlyMap<string, TidyNote> =>
  new Map(notes.map((note) => [note.path, note]));

describe('cleanup causes: unit tests generated from this BDD description: Given the worktrees that a cleanup pass keeps, When the pass writes its event, Then the event names the count and the first cause of each group, also of the groups that got no look', () => {
  it('[CCS-01] each group has its count and the cause of its first path, whatever the order of the notes (valid)', () => {
    expect(
      cleanupCausesOf(
        knownOf(
          noteOf('/b', 'kept-dirty', '2 changed paths'),
          noteOf('/c', 'kept-unpushed', '3 commits are on no remote branch'),
          noteOf('/a', 'kept-dirty', '1 ignored work files'),
        ),
        NONE,
      ),
    ).toStrictEqual({
      'kept-dirty': { count: 2, path: '/a', why: '1 ignored work files' },
      'kept-unpushed': { count: 1, path: '/c', why: '3 commits are on no remote branch' },
    });
  });

  it('[CCS-02] the waiting, live and young worktrees have a cause, and a group of zero has none (valid, invalid)', () => {
    expect(cleanupCausesOf(knownOf(), NONE)).toStrictEqual({});
    const causes = cleanupCausesOf(knownOf(), { keptRecent: 25, waiting: 372, live: 1 });
    expect(Object.keys(causes)).toStrictEqual(['kept-recent', 'waiting', 'live']);
    expect(causes).toMatchObject({
      'kept-recent': { count: 25 },
      waiting: { count: 372 },
      live: { count: 1 },
    });
  });

  it('[CCS-03] a young worktree with a note counts once (near miss)', () => {
    const known = knownOf(noteOf('/a', 'kept-recent', 'it is young'));
    expect(cleanupCausesOf(known, { ...NONE, keptRecent: 1 })).toStrictEqual({
      'kept-recent': { count: 1, path: '/a', why: 'it is young' },
    });
  });

  it('[CCS-04] a pass that removes nothing writes the causes into its event, and the worktrees over the bound are named as waiting (valid)', async () => {
    const log = fakeLog();
    const paths = ['/w/red-1', '/w/red-2', '/w/red-3'];
    const step = worktreeCleanupOf(
      {
        log,
        entries: () => done(paths.map((each) => ({ path: each, head: 'a', branch: undefined }))),
        isCandidate: () => true,
        tidy: ({ slice, note }) => {
          for (const each of slice) note(noteOf(each, 'kept-dirty', '1 changed paths'));
          return done({ worktrees: 0, scratch: 0 });
        },
        writeList: () => done(undefined),
        listFile: '/home/kept.txt',
        admins: () => done(new Map<string, string>()),
        foreign: () => done<string | undefined>(undefined),
        fingerprint: () => done<string | undefined>(undefined),
        live: () => new Set<string>(),
      },
      newCleanupMemory(),
    );
    await run(step({ now: 0, limit: 2 }));
    const event = log.events.find((each) => each.event === 'worktree-cleanup');
    expect(event?.detail).toMatchObject({
      removed: 0,
      causes: {
        'kept-dirty': { count: 2, path: '/w/red-1', why: '1 changed paths' },
        waiting: { count: 1 },
      },
    });
  });
});
