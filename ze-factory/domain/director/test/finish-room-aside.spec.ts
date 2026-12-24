import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import type { RunRecord, SlotRole } from '@better-effect/zf-model';
import {
  asideNameOf,
  roomPathOf,
  scratchRootOf,
  slotRoomPathOf,
} from '@better-effect/zf-worktrees';
import { fakeGit, fakeLog, sampleRun, SAMPLE_SLOT } from '@better-effect/zf-testkit';
import type { FakeGit, FakeLog, GitSeed } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { setRoomsAside } from '../src/finish-room-aside.ts';
import type { WorktreeEnd } from '../src/finish-worktree.ts';

const MAIN = 'a'.repeat(40);
const RUN = sampleRun({ state: 'plan', worktree: null, issue: 1617 });
const SLOT_ROOM = slotRoomPathOf('/main', '.worktrees', SAMPLE_SLOT);
const OWN_ROOM = roomPathOf('/main', '.worktrees', RUN.runId);
const TO = `${scratchRootOf('/main', '.worktrees', RUN.runId)}/${asideNameOf('plan', 1617)}`;
const PROBE = 'A  packages/lint/test/zz-probe-mapping.spec.ts';

interface Bed {
  readonly git: FakeGit;
  readonly log: FakeLog;
}

function bed(path: string, seed: GitSeed = {}): Bed {
  return {
    git: fakeGit({
      worktrees: [{ path, head: MAIN, branch: undefined }],
      marks: { [path]: RUN.runId },
      statuses: { [path]: [PROBE] },
      ...seed,
    }),
    log: fakeLog(),
  };
}

async function asideOf(
  b: Bed,
  input: { readonly role?: SlotRole; readonly run?: RunRecord } = {},
): Promise<readonly WorktreeEnd[]> {
  const deps = {
    git: b.git,
    gitLock: serialLock(),
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    log: b.log,
  };
  const ask = { slot: SAMPLE_SLOT, role: input.role ?? 'worker', run: input.run ?? RUN };
  return valueOf(await run(setRoomsAside(deps, ask)));
}

const moves = (b: Bed): readonly unknown[] =>
  b.git.calls.filter((call) => call.method === 'moveWorktree').map((call) => call.args);
const events = (b: Bed, name: string): readonly unknown[] =>
  b.log.events.filter((event) => event.event === name).map((event) => event.detail);

describe('rooms set aside at the end of a worker run: unit tests generated from this BDD description: Given a worker run with no worktree of its own that ends, When the director closes the run, Then a slot room or a room of the run that this run marked and left with changes is moved under the scratch folder of the run with the event room-set-aside and a trace line, a clean room stays, a run with its own worktree or a job slot moves nothing, and a room that cannot be moved is kept with the event room-kept and its reason (ADLR-01 to ADLR-05)', () => {
  it('[ADLR-01] the slot room that the run left with a staged probe spec is moved aside and named in the trace and the event (valid)', async () => {
    const b = bed(SLOT_ROOM);
    const ends = await asideOf(b);
    expect(moves(b)).toStrictEqual([[SLOT_ROOM, TO]]);
    expect(events(b, 'room-set-aside')).toStrictEqual([{ path: SLOT_ROOM, to: TO, at: 'run-end' }]);
    expect(ends).toStrictEqual([
      { path: SLOT_ROOM, kind: 'kept', why: `it holds changes, so it was set aside at ${TO}` },
    ]);
  });

  it('[ADLR-02] the room of the run itself, used when the slot room was kept, is moved aside too (valid)', async () => {
    const b = bed(OWN_ROOM);
    await asideOf(b);
    expect(moves(b)).toStrictEqual([[OWN_ROOM, TO]]);
  });

  it('[ADLR-03] a clean slot room stays and gives no trace line (valid)', async () => {
    const b = bed(SLOT_ROOM, { statuses: { [SLOT_ROOM]: [] } });
    expect(await asideOf(b)).toStrictEqual([]);
    expect(moves(b)).toStrictEqual([]);
  });

  it('[ADLR-04] a run with its own worktree and a job slot move nothing and read no room (invalid)', async () => {
    const own = bed(SLOT_ROOM);
    const tree = { path: '/main/.worktrees/red-1', name: 'red-1', branch: 'issue-1' };
    const withTree = sampleRun({
      worktree: { ...tree, detached: false, scratch: false, madeByThisRun: true },
    });
    expect(await asideOf(own, { run: withTree })).toStrictEqual([]);
    const job = bed(SLOT_ROOM);
    expect(await asideOf(job, { role: 'sweep' })).toStrictEqual([]);
    expect([...own.git.calls, ...job.git.calls]).toStrictEqual([]);
  });

  it('[ADLR-05] a room where a process still works is kept with the event room-kept and its reason (exceptional)', async () => {
    const b = bed(SLOT_ROOM, { processes: { [SLOT_ROOM]: [{ pid: 9, command: 'node x' }] } });
    const ends = await asideOf(b);
    expect(moves(b)).toStrictEqual([]);
    expect(ends[0]?.kind).toBe('kept');
    expect(JSON.stringify(events(b, 'room-kept'))).toContain('process 9');
  });
});
