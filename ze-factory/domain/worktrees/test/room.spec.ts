import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { makeRoom, removeRoom, roomPathOf } from '../src/room.ts';

const MAIN = '/main';
const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const OTHER_RUN = 'octo/mbp/mbp-worker-2@20261221T090000Z';
const INSTANCE = 'inst-a';
const OTHER_INSTANCE = 'inst-b';
const PATH = roomPathOf(MAIN, '.worktrees', RUN);
const INPUT = { path: PATH, runID: RUN, instance: INSTANCE };
const OWNER = { runID: RUN, instance: INSTANCE };
const HEAD = 'a'.repeat(40);

function roomGit(patch: Parameters<typeof fakeGit>[0] = {}): ReturnType<typeof fakeGit> {
  return fakeGit({
    worktrees: [{ path: PATH, head: HEAD, branch: undefined }],
    marks: { [PATH]: RUN },
    instances: { [PATH]: INSTANCE },
    ...patch,
  });
}

function methods(git: ReturnType<typeof fakeGit>): readonly string[] {
  return git.calls.map((call) => call.method);
}

describe('room of an order: unit tests generated from this BDD description: Given an order with no worktree, a fake git and the path of its room under the scratch folder of its run, When the runner makes the room and later removes it, Then a missing room is added detached at origin/main under the lock and marked with the run and the runner instance, a room that carries both marks is reused, a room whose mark is missing, unreadable or foreign is never reused, a failed add or mark is reported, and the removal is a plain remove that happens only when the mark names this run and this runner, the status is clean and no ignored work and no commit of its own is there, while any check that cannot be made keeps the room and names the reason (ADRM-30), and a clean-looking room that hides an edit behind an assume-unchanged or skip-worktree flag is kept and names the hidden path (ADRM-33)', () => {
  it('[ADRM-01] the room path is the room folder of the scratch root of the run, with a slash of the run id turned into a dash (valid)', () => {
    expect(roomPathOf('/main', '.worktrees', 'octo/mbp/w-1@20261221T100000Z')).toBe(
      '/main/.worktrees/scratch/octo-mbp-w-1@20261221T100000Z/room',
    );
  });

  it('[ADRM-02] a missing room is added detached at origin/main and marked with the run and the instance (valid)', async () => {
    const git = fakeGit();
    const made = valueOf(await run(makeRoom(git, serialLock(), INPUT)));
    expect(made).toStrictEqual({ kind: 'made', path: PATH });
    expect(git.calls.filter((call) => call.method !== 'worktrees')).toStrictEqual([
      {
        method: 'addWorktree',
        args: [{ kind: 'detached', path: PATH, commitish: 'origin/main' }],
      },
      { method: 'markWorktree', args: [PATH, RUN, INSTANCE] },
    ]);
  });

  it('[ADRM-03] a room that carries the mark of this run and this instance is reused without an add (valid)', async () => {
    const git = roomGit();
    const made = valueOf(await run(makeRoom(git, serialLock(), INPUT)));
    expect(made).toStrictEqual({ kind: 'reused', path: PATH });
    expect(methods(git)).not.toContain('addWorktree');
    expect(methods(git)).not.toContain('markWorktree');
  });

  it('[ADRM-04] a room whose mark names another run is refused and left as it is (invalid)', async () => {
    const git = roomGit({ marks: { [PATH]: OTHER_RUN } });
    const made = valueOf(await run(makeRoom(git, serialLock(), INPUT)));
    expect(made).toStrictEqual({
      kind: 'failed',
      detail: `the mark of the room ${PATH} is "${OTHER_RUN}", not this run`,
    });
    expect(methods(git)).not.toContain('addWorktree');
    expect(methods(git)).not.toContain('markWorktree');
  });

  it('[ADRM-05] a failed add is reported with the stderr of git and no mark is written (invalid)', async () => {
    const git = fakeGit();
    git.failNext('addWorktree', 'fatal: cannot lock ref');
    const made = valueOf(await run(makeRoom(git, serialLock(), INPUT)));
    expect(made).toStrictEqual({ kind: 'failed', detail: 'fatal: cannot lock ref' });
    expect(methods(git)).not.toContain('markWorktree');
  });

  it('[ADRM-06] a clean room that carries the mark of this run and this instance is removed with the plain remove, never forced (valid)', async () => {
    const git = roomGit();
    const removed = valueOf(await run(removeRoom(git, serialLock(), PATH, OWNER)));
    expect(removed).toStrictEqual({ kind: 'removed' });
    expect(git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([
      { method: 'removeWorktree', args: [PATH, false] },
    ]);
  });

  it('[ADRM-33] a room that looks clean but hides an edit behind an index flag is kept and names the hidden path, and the index flags that cannot be read keep it too (invalid, exceptional)', async () => {
    const hiding = roomGit({ tags: 'S src/model.ts\0' });
    expect(valueOf(await run(removeRoom(hiding, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `${PATH} has an edit that git does not see in src/model.ts, which is marked assume-unchanged or skip-worktree`,
    });
    expect(methods(hiding)).not.toContain('removeWorktree');
    const unreadable = roomGit();
    unreadable.failNext('indexTags', 'fatal: index file corrupt');
    expect(valueOf(await run(removeRoom(unreadable, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the index flags of ${PATH} cannot be read: fatal: index file corrupt`,
    });
    expect(methods(unreadable)).not.toContain('removeWorktree');
  });

  it('[ADRM-07] a room with a changed path is kept and the reason counts the paths (invalid)', async () => {
    const git = roomGit({ statuses: { [PATH]: [' M AGENTS.md', '?? notes.md'] } });
    const removed = valueOf(await run(removeRoom(git, serialLock(), PATH, OWNER)));
    expect(removed).toStrictEqual({
      kind: 'kept',
      reason: `the room ${PATH} holds 2 changed paths`,
    });
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADRM-08] an unreadable mark makes the room fail to be made and keeps it on the removal (exceptional)', async () => {
    const made = roomGit();
    made.failNext('readWorktreeMark', 'cannot read run-id');
    expect(valueOf(await run(makeRoom(made, serialLock(), INPUT)))).toStrictEqual({
      kind: 'failed',
      detail: `the mark of the room ${PATH} cannot be read: cannot read run-id`,
    });
    expect(methods(made)).not.toContain('addWorktree');
    const kept = roomGit();
    kept.failNext('readWorktreeMark', 'cannot read run-id');
    expect(valueOf(await run(removeRoom(kept, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the mark of the room ${PATH} cannot be read: cannot read run-id`,
    });
    expect(methods(kept)).not.toContain('removeWorktree');
  });

  it('[ADRM-09] a room with no mark is never reused and never removed (invalid)', async () => {
    const marks = {};
    const made = roomGit({ marks });
    expect(valueOf(await run(makeRoom(made, serialLock(), INPUT)))).toStrictEqual({
      kind: 'failed',
      detail: `the mark of the room ${PATH} is missing, not this run`,
    });
    const kept = roomGit({ marks });
    expect(valueOf(await run(removeRoom(kept, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the mark of the room ${PATH} is missing, not this run`,
    });
    expect(methods(made)).not.toContain('addWorktree');
    expect(methods(kept)).not.toContain('removeWorktree');
  });

  it('[ADRM-10] a room of the right run but another runner instance fails to be made and is not removed (invalid)', async () => {
    const instances = { [PATH]: OTHER_INSTANCE };
    const made = roomGit({ instances });
    expect(valueOf(await run(makeRoom(made, serialLock(), INPUT)))).toStrictEqual({
      kind: 'failed',
      detail: `the instance of the room ${PATH} is "${OTHER_INSTANCE}", not this runner`,
    });
    expect(methods(made)).not.toContain('addWorktree');
    const kept = roomGit({ instances });
    expect(valueOf(await run(removeRoom(kept, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the instance of the room ${PATH} is "${OTHER_INSTANCE}", not this runner`,
    });
    expect(methods(kept)).not.toContain('removeWorktree');
  });

  it('[ADRM-11] an unreadable instance keeps the room (exceptional)', async () => {
    const git = roomGit();
    git.failNext('readWorktreeInstance', 'cannot read instance');
    expect(valueOf(await run(removeRoom(git, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the instance of the room ${PATH} cannot be read: cannot read instance`,
    });
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADRM-12] ignored work keeps the room, and build output alone does not (invalid)', async () => {
    const holding = roomGit({ ignored: { [PATH]: ['node_modules/', 'notes/agent.md', 'tmp/'] } });
    expect(valueOf(await run(removeRoom(holding, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the room ${PATH} holds 2 ignored work paths`,
    });
    expect(methods(holding)).not.toContain('removeWorktree');
    const building = roomGit({ ignored: { [PATH]: ['node_modules/', '.nx/', 'dist/'] } });
    expect(valueOf(await run(removeRoom(building, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'removed',
    });
  });

  it('[ADRM-13] a status that cannot be read keeps the room (exceptional)', async () => {
    const git = roomGit();
    git.failNext('status', 'fatal: not a git repository');
    expect(valueOf(await run(removeRoom(git, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the status of the room ${PATH} cannot be read: fatal: not a git repository`,
    });
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADRM-14] a list of ignored files that cannot be read keeps the room (exceptional)', async () => {
    const git = roomGit();
    git.failNext('ignored', 'fatal: bad index');
    expect(valueOf(await run(removeRoom(git, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the ignored files of the room ${PATH} cannot be read: fatal: bad index`,
    });
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADRM-15] a commit that origin/main lacks, or a count that cannot be made, keeps the room (invalid)', async () => {
    const committed = roomGit({ ranges: { [`${PATH} origin/main..HEAD`]: 1 } });
    expect(valueOf(await run(removeRoom(committed, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the room ${PATH} holds 1 commits that origin/main lacks`,
    });
    const unknown = roomGit();
    unknown.failNext('countCommits', 'fatal: bad revision');
    expect(valueOf(await run(removeRoom(unknown, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the commits of the room ${PATH} cannot be counted: fatal: bad revision`,
    });
    expect(methods(committed)).not.toContain('removeWorktree');
    expect(methods(unknown)).not.toContain('removeWorktree');
  });

  it('[ADRM-16] a remove that git refuses keeps the room and names the stderr (exceptional)', async () => {
    const git = roomGit();
    git.failNext('removeWorktree', 'contains modified or untracked files');
    expect(valueOf(await run(removeRoom(git, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the room ${PATH} was not removed: contains modified or untracked files`,
    });
  });

  it('[ADRM-17] a list of worktrees that cannot be read fails the make, and a failed mark is reported (exceptional)', async () => {
    const listing = fakeGit();
    listing.failNext('worktrees', 'fatal: no repository');
    expect(valueOf(await run(makeRoom(listing, serialLock(), INPUT)))).toStrictEqual({
      kind: 'failed',
      detail: 'fatal: no repository',
    });
    expect(methods(listing)).not.toContain('addWorktree');
    const marking = fakeGit();
    marking.failNext('markWorktree', 'cannot write run-id');
    expect(valueOf(await run(makeRoom(marking, serialLock(), INPUT)))).toStrictEqual({
      kind: 'failed',
      detail: 'cannot write run-id',
    });
    expect(marking.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([
      { method: 'removeWorktree', args: [PATH, false] },
    ]);
  });

  it('[ADRM-31] a mark that cannot be written removes the fresh room again with a plain remove, and names both faults when that remove fails too (exceptional)', async () => {
    const git = fakeGit();
    git.failNext('markWorktree', 'cannot write run-id');
    expect(valueOf(await run(makeRoom(git, serialLock(), INPUT)))).toStrictEqual({
      kind: 'failed',
      detail: 'cannot write run-id',
    });
    expect(methods(git)).toStrictEqual([
      'worktrees',
      'addWorktree',
      'markWorktree',
      'removeWorktree',
    ]);
    expect(git.calls.at(-1)).toStrictEqual({ method: 'removeWorktree', args: [PATH, false] });
    const stuck = fakeGit();
    stuck.failNext('markWorktree', 'cannot write run-id');
    stuck.failNext('removeWorktree', 'locked');
    expect(valueOf(await run(makeRoom(stuck, serialLock(), INPUT)))).toStrictEqual({
      kind: 'failed',
      detail: 'cannot write run-id; the fresh room was not removed: locked',
    });
  });

  it('[ADRM-32] a process that works in the room keeps it, and a process list that cannot be read keeps it too (invalid, exceptional)', async () => {
    const busy = roomGit({ processes: { [PATH]: [{ pid: 4242, command: 'codex --no-daemon' }] } });
    expect(valueOf(await run(removeRoom(busy, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `process 4242 codex --no-daemon still works in the room ${PATH}`,
    });
    expect(methods(busy)).not.toContain('removeWorktree');
    const unknown = roomGit();
    unknown.failNext('processesIn', 'lsof failed');
    expect(valueOf(await run(removeRoom(unknown, serialLock(), PATH, OWNER)))).toStrictEqual({
      kind: 'kept',
      reason: `the processes of the room ${PATH} cannot be listed: lsof failed`,
    });
    expect(methods(unknown)).not.toContain('removeWorktree');
  });
});
