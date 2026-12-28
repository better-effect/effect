import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { foreignReason, pruneLeftovers } from '../src/leftover.ts';
import type { LeftoverScope } from '../src/leftover.ts';
import { pruneRooms } from '../src/room-prune.ts';
import { pruneScratches } from '../src/scratch-prune.ts';
import type { RunStanding } from '../src/standing.ts';
import type { TidyNote } from '../src/tidy-note.ts';

const ROOT = '/main/.worktrees';
const OWNER = 'octo/mbp/';
const INSTANCE = 'inst-a';
const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const HEAD = 'a'.repeat(40);
const PATH = `${ROOT}/red-12`;
const SCRATCH = `${ROOT}/scratch/octo-mbp-mbp-worker-1@20261221T100000Z/red-12-scratch`;
const ROOM = `${ROOT}/scratch/slot-w1/room`;

function standing(value: RunStanding) {
  return (): Op<RunStanding> => op('standing')(async () => Promise.resolve(value));
}

interface Seen {
  readonly notes: TidyNote[];
  readonly scope: LeftoverScope;
}

function seenOf(value: RunStanding = 'ended', patch: Partial<LeftoverScope> = {}): Seen {
  const notes: TidyNote[] = [];
  const scope: LeftoverScope = {
    owner: OWNER,
    instance: INSTANCE,
    standing: standing(value),
    lock: serialLock(),
    note: (note) => notes.push(note),
    ...patch,
  };
  return { notes, scope };
}

function world(
  patch: Parameters<typeof fakeGit>[0] = {},
  mark: string | null = RUN,
  instance: string | null = INSTANCE,
  path = PATH,
): ReturnType<typeof fakeGit> {
  return fakeGit({
    worktrees: [{ path, head: HEAD, branch: path === PATH ? 'issue-12' : undefined }],
    marks: mark === null ? {} : { [path]: mark },
    instances: instance === null ? {} : { [path]: instance },
    ...patch,
  });
}

async function pruneOf(git: ReturnType<typeof fakeGit>, seen: Seen): Promise<number> {
  return valueOf(await run(pruneLeftovers(git, seen.scope, { root: ROOT, keep: new Set() })))
    .length;
}

function outcomes(seen: Seen): readonly string[] {
  return seen.notes.map((note) => `${note.outcome}:${note.name}`);
}

describe('tidy notes: unit tests generated from this BDD description: Given the worktrees of the director that the prune passes look at, When a pass keeps a worktree, Then the pass tells why with one note: a worktree with no mark, a mark of another owner, an old mark with no instance id, a mark of another instance and a run not known to have ended are not owned, a run that holds a slot and a process of a stranger are in use, a changed file or an ignored work file is dirty, a commit on no remote branch is unpushed, and a git error is unread, while a removal gives no kept note (ADTN-01 to ADTN-09), and the text of a mark alone tells whether another runner owns the worktree (ADTN-10)', () => {
  it('[ADTN-01] an owned, ended, clean worktree is removed and gives no kept note (valid)', async () => {
    const seen = seenOf();
    const git = world({ ranges: { [`${PATH} origin/main..HEAD`]: 0 } });
    expect(await pruneOf(git, seen)).toBe(1);
    expect(seen.notes).toStrictEqual([]);
  });

  it('[ADTN-02] a worktree with no mark and one with the mark of another login are not owned (invalid)', async () => {
    const none = seenOf();
    expect(await pruneOf(world({}, null), none)).toBe(0);
    expect(none.notes.map((note) => [note.outcome, note.why])).toStrictEqual([
      ['kept-not-owned', 'it has no run mark'],
    ]);
    const other = seenOf();
    expect(await pruneOf(world({}, 'someone/else/w@20261221T100000Z'), other)).toBe(0);
    expect(outcomes(other)).toStrictEqual(['kept-not-owned:red-12']);
  });

  it('[ADTN-03] an old mark with no instance id and a mark of another instance are not owned and say which (invalid)', async () => {
    const old = seenOf();
    expect(await pruneOf(world({}, RUN, null), old)).toBe(0);
    expect(old.notes[0]?.why).toBe('its mark is in the old form with no instance id');
    const other = seenOf();
    expect(await pruneOf(world({}, RUN, 'inst-b'), other)).toBe(0);
    expect(other.notes[0]?.why).toBe('its mark names another runner instance');
  });

  it('[ADTN-04] a run that holds a slot is in use and a run that is not known to have ended is not owned (invalid)', async () => {
    const live = seenOf('live');
    expect(await pruneOf(world(), live)).toBe(0);
    expect(outcomes(live)).toStrictEqual(['kept-in-use:red-12']);
    const unknown = seenOf('unknown');
    expect(await pruneOf(world(), unknown)).toBe(0);
    expect(unknown.notes[0]).toMatchObject({
      outcome: 'kept-not-owned',
      why: 'its run is not known to have ended',
    });
  });

  it('[ADTN-05] a process of a stranger in the worktree is in use (invalid)', async () => {
    const seen = seenOf();
    const git = world({ processes: { [PATH]: [{ pid: 9, command: 'vim notes.md' }] } });
    expect(await pruneOf(git, seen)).toBe(0);
    expect(seen.notes[0]).toMatchObject({ outcome: 'kept-in-use', why: 'a process works in it' });
  });

  it('[ADTN-06] a worktree with a changed file is dirty and one with an ignored work file is dirty (invalid)', async () => {
    const changed = seenOf();
    const git = world({
      statuses: { [PATH]: ['?? x'] },
      ranges: { [`${PATH} origin/main..HEAD`]: 0 },
    });
    expect(await pruneOf(git, changed)).toBe(0);
    expect(outcomes(changed)).toStrictEqual(['kept-dirty:red-12']);
    const ignored = seenOf();
    const second = world({
      ignored: { [PATH]: ['notes/todo.md'] },
      ranges: { [`${PATH} origin/main..HEAD`]: 0 },
    });
    expect(await pruneOf(second, ignored)).toBe(0);
    expect(outcomes(ignored)).toStrictEqual(['kept-dirty:red-12']);
  });

  it('[ADTN-07] a worktree with commits on no remote branch is unpushed with the count (invalid)', async () => {
    const seen = seenOf();
    const git = world({ ranges: { [`${PATH} origin/main..HEAD`]: 3 } });
    expect(await pruneOf(git, seen)).toBe(0);
    expect(seen.notes[0]).toMatchObject({
      outcome: 'kept-unpushed',
      why: '3 commits are on no remote branch',
    });
  });

  it('[ADTN-08] a git error while it reads the mark or the status changes nothing and is unread, and the pass goes on (exceptional)', async () => {
    const mark = seenOf();
    const first = world({ ranges: { [`${PATH} origin/main..HEAD`]: 0 } });
    first.failNext('readWorktreeMark', 'fatal: no admin folder');
    expect(await pruneOf(first, mark)).toBe(0);
    expect(outcomes(mark)).toStrictEqual(['kept-unread:red-12']);
    const status = seenOf();
    const second = world({ ranges: { [`${PATH} origin/main..HEAD`]: 0 } });
    second.failNext('status', 'fatal: cannot read');
    expect(await pruneOf(second, status)).toBe(0);
    expect(outcomes(status)).toStrictEqual(['kept-unread:red-12']);
    expect(second.calls.map((call) => call.method)).not.toContain('removeWorktree');
  });

  it('[ADTN-09] a scratch worktree with commits is unpushed, one with an operation in progress is dirty, and a room with changes is dirty (invalid)', async () => {
    const unpushed = seenOf();
    const scratch = world(
      { ranges: { [`${SCRATCH} origin/main..HEAD`]: 2 } },
      RUN,
      INSTANCE,
      SCRATCH,
    );
    const input = {
      root: ROOT,
      keep: new Set<string>(),
      legacyRoot: '/main/.git/scratch',
      sinkOf: () => ({
        fileOf: () => async () => Promise.resolve({ kind: 'ok' as const, value: undefined }),
        seal: () => async () => Promise.resolve({ kind: 'ok' as const, value: false }),
        discard: () => async () => Promise.resolve({ kind: 'ok' as const, value: undefined }),
      }),
    };
    const ends = valueOf(await run(pruneScratches(scratch, unpushed.scope, input)));
    expect(ends.map((end) => end.kind)).toStrictEqual(['kept']);
    expect(unpushed.notes[0]).toMatchObject({ outcome: 'kept-unpushed' });
    const busy = seenOf();
    const merging = world({ operation: 'MERGE_HEAD' }, RUN, INSTANCE, SCRATCH);
    valueOf(await run(pruneScratches(merging, busy.scope, input)));
    expect(busy.notes[0]).toMatchObject({ outcome: 'kept-dirty' });
    const room = seenOf();
    const rooms = world({ statuses: { [ROOM]: ['?? y'] } }, RUN, INSTANCE, ROOM);
    valueOf(await run(pruneRooms(rooms, room.scope, { root: ROOT, keep: new Set() })));
    expect(room.notes[0]).toMatchObject({ outcome: 'kept-dirty', name: 'room' });
  });

  it('[ADTN-10] the text of a mark gives a reason for each foreign or missing mark and none for a mark of this runner (valid, invalid)', () => {
    const scope = { owner: OWNER, instance: INSTANCE };
    expect(foreignReason(scope, `${RUN}\n${INSTANCE}\n`)).toBeUndefined();
    expect(foreignReason(scope, undefined)).toBe('it has no run mark');
    expect(foreignReason(scope, '\n')).toBe('it has no run mark');
    expect(foreignReason(scope, 'someone/else/w@20261221T100000Z\ninst-a\n')).toBe(
      'its mark names another login or machine, or is no run id',
    );
    expect(foreignReason(scope, `${RUN}\n`)).toBe(
      'its mark is in the old form with no instance id',
    );
    expect(foreignReason(scope, `${RUN}\ninst-b\n`)).toBe('its mark names another runner instance');
    expect(foreignReason({ owner: '', instance: '' }, `${RUN}\n\n`)).toBeDefined();
  });
});
