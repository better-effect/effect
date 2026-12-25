import { panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  SAMPLE_ISSUE,
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
} from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import type { FinishDeps } from '../src/finish-types.ts';
import { TAIL_FILE, tailKey } from '../src/finish-tail.ts';
import { finishBench, prepareFiles, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const SCRATCH = `${SAMPLE_MAIN_CLONE}/.worktrees/scratch/${SAMPLE_RUN.replaceAll('/', '-')}/red-3562-scratch`;
const POOL_MARK = 'octo/mbp/pool@20261218T095000Z';
const POOL_ROOM = `${SAMPLE_MAIN_CLONE}/.worktrees/scratch/pool/room-20261218T095000Z`;
const LIST_FILE = `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`;

async function finished(
  patchOf: (bench: FinishBench) => Partial<FinishDeps> = () => ({}),
  git: Partial<NonNullable<FinishSeed['git']>> = {},
  listed: readonly string[] = [SCRATCH],
): Promise<FinishBench> {
  const seed: FinishSeed = {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
    texts: {
      [LIST_FILE]: listed
        .map((path) => `${JSON.stringify({ path, ref: 'issue-branch' })}\n`)
        .join(''),
    },
    git: {
      worktrees: [
        { path: WORKTREE, head: 'a'.repeat(40), branch: 'issue-3562' },
        { path: SCRATCH, head: 'b'.repeat(40), branch: undefined },
        { path: POOL_ROOM, head: 'b'.repeat(40), branch: undefined },
      ],
      marks: { [WORKTREE]: SAMPLE_RUN, [SCRATCH]: SAMPLE_RUN, [POOL_ROOM]: POOL_MARK },
      ...git,
    },
  };
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  const deps = { ...bench.deps, detachTail: true, lateScratches: true, ...patchOf(bench) };
  const end = await run(
    finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none' }),
  );
  expect(end).toMatchObject({ kind: 'ok', value: { kind: 'finished' } });
  return bench;
}

function removals(bench: FinishBench): readonly unknown[] {
  return bench.git.calls
    .filter((call) => call.method === 'removeWorktree')
    .map((call) => call.args[0]);
}

async function tailRun(bench: FinishBench): Promise<void> {
  const work = bench.later.find((entry) => entry.key === tailKey(SAMPLE_RUN))?.work;
  if (work !== undefined) expect(await run(work)).toMatchObject({ kind: 'ok' });
}

function traceOf(bench: FinishBench): string {
  const bodies = bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
  return bodies.filter((body) => body.startsWith('TRACE')).join('\n');
}

describe('scratch worktrees in the tail: unit tests generated from this BDD description: Given a run with its own worktree and one scratch worktree and the detached tail, When finishTail.scratches is on, Then the slot is free with only the own worktree removed and the tail removes the scratch (FTS-01), a scratch that the tail keeps is named in the trace (FTS-02), with the key off or no tail the scratch goes inside the slot (FTS-03), and a tail that cannot be written removes the scratch in the slot before the trace (FTS-04), and no room of the pool goes (FTS-05)', () => {
  it('[FTS-01] the slot is free before the scratch is removed, and the tail removes it and gives its time (valid)', async () => {
    const bench = await finished();
    expect(bench.cell.get().slots[0]).toMatchObject({ run: null, phase: 'free' });
    expect(removals(bench)).toStrictEqual([WORKTREE]);
    await tailRun(bench);
    expect(removals(bench)).toStrictEqual([WORKTREE, SCRATCH]);
    const ended = bench.log.events.find((event) => event.event === 'tail-ended');
    expect(typeof ended?.detail?.['scratchesMs']).toBe('number');
    expect(traceOf(bench)).toContain(`run=${SAMPLE_RUN}`);
  });

  it('[FTS-02] a scratch with a merge in progress is kept by the tail and named in the trace (invalid)', async () => {
    const bench = await finished(undefined, { operations: { [SCRATCH]: 'MERGE_HEAD' } });
    await tailRun(bench);
    expect(removals(bench)).toStrictEqual([WORKTREE]);
    expect(traceOf(bench)).toContain(`worktree kept: ${SCRATCH} (`);
  });

  it('[FTS-03] with the key off, and with no detached tail, the scratch is removed inside the slot (invalid)', async () => {
    const off = await finished(() => ({ lateScratches: false }));
    expect(removals(off)).toStrictEqual([WORKTREE, SCRATCH]);
    const inside = await finished(() => ({ detachTail: false }));
    expect(removals(inside)).toStrictEqual([WORKTREE, SCRATCH]);
    expect(inside.later.some((entry) => entry.key.startsWith('tail:'))).toBe(false);
  });

  it('[FTS-04] a tail record that cannot be written removes the scratch in the slot and posts the trace once (exceptional)', async () => {
    const bench = await finished(({ deps: { files } }) => ({
      files: {
        ...files,
        write: (dir, name, text) =>
          name === TAIL_FILE ? panic('disk full') : files.write(dir, name, text),
      },
    }));
    expect(removals(bench)).toStrictEqual([WORKTREE, SCRATCH]);
    expect(bench.later.some((entry) => entry.key.startsWith('tail:'))).toBe(false);
    expect(traceOf(bench).match(/^TRACE/gmu)).toHaveLength(1);
  });

  it('[FTS-05] a room of the pool stays, also when the list of the run names its path (invalid)', async () => {
    for (const patch of [undefined, () => ({ lateScratches: false })]) {
      const bench = await finished(patch, {}, [SCRATCH, POOL_ROOM]);
      await tailRun(bench);
      expect(removals(bench)).toStrictEqual([WORKTREE, SCRATCH]);
    }
  });
});
