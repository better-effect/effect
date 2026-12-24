import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { asideNameOf, setRoomAside } from '../src/room-aside.ts';
import type { RoomAside } from '../src/room-aside.ts';
import { slotRoomPathOf } from '../src/room-reuse.ts';
import { inScratchPlace, issueOfScratch } from '../src/scratch-prune.ts';
import { scratchRootOf } from '../src/worktree-plan.ts';

const MAIN = 'a'.repeat(40);
const RUN = 'octo/mbp/hd-worker-1@20261224T050000Z';
const ROOM = slotRoomPathOf('/main', '.worktrees', 'hd-worker-1');
const TO = `${scratchRootOf('/main', '.worktrees', RUN)}/${asideNameOf('plan', 1617)}`;

function gitOf(seed: GitSeed = {}): FakeGit {
  return fakeGit({
    worktrees: [{ path: ROOM, head: MAIN, branch: undefined }],
    marks: { [ROOM]: RUN },
    instances: { [ROOM]: 'inst-a' },
    statuses: { [ROOM]: ['A  packages/lint/test/zz-probe-mapping.spec.ts'] },
    ...seed,
  });
}

async function asideOf(git: FakeGit): Promise<RoomAside> {
  return valueOf(await run(setRoomAside(git, serialLock(), { path: ROOM, runID: RUN, to: TO })));
}

const moves = (git: FakeGit): readonly unknown[] =>
  git.calls.filter((call) => call.method === 'moveWorktree').map((call) => call.args);

describe('room set aside: unit tests generated from this BDD description: Given the slot room that a run used and left with changes, When the run ends, Then the room is moved with git worktree move to a folder under the scratch folder of that run, named so that the age rule of the scratch cleanup saves its patch and removes it later, and its mark follows it, while a clean room, a room of another run, a missing room, a room on a branch, a room where a process works or an operation runs, and a failed move leave the room where it is and say why (ADRA-01 to ADRA-07)', () => {
  it('[ADRA-01] a room with a staged probe spec moves to the run folder of the scratch root, keeps its mark and leaves the slot path free (valid)', async () => {
    const git = gitOf();
    expect(await asideOf(git)).toStrictEqual({ kind: 'moved', to: TO });
    expect(moves(git)).toStrictEqual([[ROOM, TO]]);
    const listed = valueOf(await run(git.worktrees())).map((tree) => tree.path);
    expect(listed).toStrictEqual([TO]);
    expect(valueOf(await run(git.readWorktreeMark(TO)))).toBe(RUN);
  });

  it('[ADRA-02] the name of the moved room is one that the scratch cleanup reads as a scratch of the issue in the place of a run (valid)', () => {
    expect(asideNameOf('plan-review', 12)).toBe('left-room-plan-review-12-scratch');
    expect(issueOfScratch(asideNameOf('plan', 1617))).toBe('1617');
    expect(inScratchPlace({ root: '/main/.worktrees', legacyRoot: '/main/.git' }, TO)).toBe(true);
  });

  it('[ADRA-03] a clean room stays and is not moved (valid)', async () => {
    const git = gitOf({ statuses: { [ROOM]: [] } });
    expect(await asideOf(git)).toStrictEqual({ kind: 'clean' });
    expect(moves(git)).toStrictEqual([]);
  });

  it('[ADRA-04] a room of another run, a missing room and a room on a branch are not moved (invalid)', async () => {
    const other = gitOf({ marks: { [ROOM]: 'octo/mbp/hd-worker-1@20261224T040000Z' } });
    expect((await asideOf(other)).kind).toBe('not-own');
    const missing = gitOf({ worktrees: [] });
    expect(await asideOf(missing)).toStrictEqual({ kind: 'absent' });
    const branch = gitOf({ worktrees: [{ path: ROOM, head: MAIN, branch: 'issue-1' }] });
    expect((await asideOf(branch)).kind).toBe('kept');
    for (const git of [other, missing, branch]) expect(moves(git)).toStrictEqual([]);
  });

  it('[ADRA-05] a room where a process works or an operation runs is kept and named (invalid)', async () => {
    const busy = gitOf({ processes: { [ROOM]: [{ pid: 7, command: 'node probe.ts' }] } });
    const kept = await asideOf(busy);
    expect(kept.kind === 'kept' ? kept.reason : '').toContain('process 7');
    const merging = gitOf({ operations: { [ROOM]: 'MERGE_HEAD' } });
    expect((await asideOf(merging)).kind).toBe('kept');
    expect([...moves(busy), ...moves(merging)]).toStrictEqual([]);
  });

  it('[ADRA-06] a move that git refuses keeps the room in place with the reason (exceptional)', async () => {
    const git = gitOf();
    git.failNext('moveWorktree', 'fatal: target exists');
    const kept = await asideOf(git);
    expect(kept.kind).toBe('kept');
    expect(valueOf(await run(git.worktrees())).map((tree) => tree.path)).toStrictEqual([ROOM]);
  });

  it('[ADRA-07] a status that cannot be read counts as a change, so the room is moved and nothing is lost (exceptional)', async () => {
    const git = gitOf();
    git.failNext('status', 'fatal: index locked');
    expect(await asideOf(git)).toStrictEqual({ kind: 'moved', to: TO });
  });
});
