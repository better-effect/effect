import { describe, expect, it } from '@rstest/core';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { run } from '@better-effect/kernel';
import { roomPathOf, slotRoomPathOf } from '@better-effect/zf-worktrees';
import {
  SAMPLE_ISSUE,
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
} from '@better-effect/zf-testkit';

const SLOT_ROOM = slotRoomPathOf(SAMPLE_MAIN_CLONE, '.worktrees', SAMPLE_SLOT);
const RUN_ROOM = roomPathOf(SAMPLE_MAIN_CLONE, '.worktrees', SAMPLE_RUN);

function roomSeed(marks: Readonly<Record<string, string>>): FinishSeed {
  return completedSeed({
    endOutcome: 'needs-person',
    run: { worktree: null },
    git: { worktrees: [], marks },
  });
}

function completedSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
    ...patch,
  };
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, GREEN_READY_BODIES);
  return bench;
}

function lastTrace(bench: FinishBench): string {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
}

function removals(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'removeWorktree').length;
}

describe('finish end of the harness: unit tests generated from this BDD description: Given a run that finishes with a harness that works in the worktree, When the finish closes the run, Then the harness is ended by the session after the release step and the paused step and before the process, status and ignored checks and before the removal, a harness that does not exit or whose end is deferred keeps the worktree with its reason in the trace, a follow-up round keeps the harness, a paused run that continues ends it and a stop now ends it too', () => {
  it('[FIN-50] the end of the session comes before the process check and the removal, and it gets the transcript of the run (valid)', async () => {
    const bench = await started(completedSeed());
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', runDir: SAMPLE_RUN_DIR });
    const at = bench.timeline.indexOf('endSession');
    expect(at).toBe(0);
    expect(bench.timeline.findIndex((line) => line.startsWith('processesIn'))).toBeGreaterThan(at);
    expect(bench.timeline.indexOf(`removeWorktree ${WORKTREE}`)).toBeGreaterThan(at);
    expect(bench.ended).toStrictEqual([
      { slot: bench.input.slot, transcript: `${SAMPLE_RUN_DIR}/transcript.txt` },
    ]);
  });

  it('[FIN-51] a harness that does not exit keeps the worktree, names the reason in the trace and checks no process (invalid)', async () => {
    const bench = await started(completedSeed({ endOutcome: 'needs-person' }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(removals(bench)).toBe(0);
    expect(bench.timeline).toStrictEqual(['endSession']);
    expect(lastTrace(bench)).toContain(`worktree kept: ${WORKTREE} (the harness did not exit)`);
  });

  it('[FIN-52] a harness whose end is deferred keeps the worktree with the reason of the deferral (exceptional)', async () => {
    const bench = await started(completedSeed({ endOutcome: 'deferred' }));
    await runFinish(bench);
    expect(removals(bench)).toBe(0);
    expect(lastTrace(bench)).toContain(
      `worktree kept: ${WORKTREE} (the end of the harness was deferred)`,
    );
  });

  it('[FIN-53] a follow-up round keeps the harness: no end, no removal (valid)', async () => {
    const stdout =
      'build-lint  1.0s  FAIL\naffected  1.0s  ok\nrepository  1.0s  ok\nno-stubs  1.0s  ok';
    const bench = await started({
      state: 'green',
      effects: GREEN_HANDOFF,
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
      rules: [
        { match: ['pnpm', 'preflight'], output: { stdout } },
        { match: ['git', 'rev-list'] },
        { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
        { match: ['pnpm', 'nx'] },
      ],
    });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.timeline).toStrictEqual([]);
    expect(bench.ended).toStrictEqual([]);
  });

  it('[FIN-54] a paused run that continues and a stop now both end the session before they go on (valid)', async () => {
    const paused = await started(
      completedSeed({ noReleaseReason: true, result: { outcome: 'paused', step: 'check' } }),
    );
    expect(await runFinish(paused)).toMatchObject({ kind: 'continued' });
    expect(paused.ended).toHaveLength(1);
    expect(removals(paused)).toBe(0);
    const stopped = await started(completedSeed());
    await runFinish(stopped, { stopping: 'now' });
    expect(stopped.ended).toHaveLength(1);
    expect(stopped.timeline[0]).toBe('endSession');
  });

  it('[FIN-55] a run that is already marked cleared is not ended a second time (exceptional)', async () => {
    const bench = await started(
      completedSeed({
        run: {
          finish: { released: false, worktreeRemoved: false, tracePosted: false, cleared: true },
        },
      }),
    );
    await runFinish(bench);
    expect(bench.ended).toStrictEqual([]);
    expect(bench.timeline[0]).toMatch(/^processesIn/u);
  });

  it('[FIN-80] a worker run with no worktree whose harness did not exit keeps the room of its slot and the trace names that path (valid)', async () => {
    const bench = await started(roomSeed({ [SLOT_ROOM]: SAMPLE_RUN }));
    await runFinish(bench);
    expect(removals(bench)).toBe(0);
    expect(lastTrace(bench)).toContain(`worktree kept: ${SLOT_ROOM} (the harness did not exit)`);
  });

  it('[FIN-81] a worker run whose slot room carries no mark of this run, or whose mark cannot be read, names the room of its own run (invalid, exceptional)', async () => {
    const foreign = await started(roomSeed({ [SLOT_ROOM]: 'another-run' }));
    await runFinish(foreign);
    expect(lastTrace(foreign)).toContain(`worktree kept: ${RUN_ROOM} (the harness did not exit)`);
    const unread = await started(roomSeed({ [SLOT_ROOM]: SAMPLE_RUN }));
    unread.git.failNext('readWorktreeMark', 'cannot read run-id');
    await runFinish(unread);
    expect(lastTrace(unread)).toContain(`worktree kept: ${RUN_ROOM} (the harness did not exit)`);
  });

  it('[FIN-82] a job run keeps and names the room of its own run, even when a slot room carries the same mark (valid)', async () => {
    const bench = await started(roomSeed({ [SLOT_ROOM]: SAMPLE_RUN }));
    await run(
      bench.cell.update((state) => ({
        ...state,
        slots: state.slots.map((slot) => ({ ...slot, role: 'sweep' as const })),
      })),
    );
    await runFinish(bench);
    expect(lastTrace(bench)).toContain(`worktree kept: ${RUN_ROOM} (the harness did not exit)`);
  });
});
