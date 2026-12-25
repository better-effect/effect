import { err, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { TrackerError } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import {
  SAMPLE_ISSUE,
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
} from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import type { FinishDeps } from '../src/finish-types.ts';
import { TAIL_FILE, TRACE_PENDING_FILE, tailKey } from '../src/finish-tail.ts';
import { recoverTails } from '../src/tail-recover.ts';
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

function refusedTrace(tracker: FinishDeps['tracker']): Pick<FinishDeps['tracker'], 'postComment'> {
  const error = new TrackerError({
    message: 'lane',
    class: 'rate-limited',
    status: undefined,
    write: true,
    refused: 'lane',
  });
  return {
    postComment: (issue, body) =>
      body.startsWith('TRACE')
        ? async () => Promise.resolve(err(error))
        : tracker.postComment(issue, body),
  };
}

async function recovered(bench: FinishBench): Promise<number | undefined> {
  await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'run-id', `${SAMPLE_RUN}\n`));
  const works: Op<void, StateError>[] = [];
  const done = await run(
    recoverTails(bench.deps, {
      roots: [SAMPLE_RUN_DIR.slice(0, SAMPLE_RUN_DIR.lastIndexOf('/'))],
      live: () => new Set<string>(),
      has: () => false,
      start: (_, work) => {
        works.push(work);
      },
    }),
  );
  for (const work of works) await run(work);
  return done.kind === 'ok' ? done.value : undefined;
}

describe('scratch worktrees in the tail: unit tests generated from this BDD description: Given a run with its own worktree and one scratch worktree and the detached tail, When finishTail.scratches is on, Then the slot is free with only the own worktree removed and the tail removes the scratch (FTS-01), a scratch that the tail keeps is named in the trace (FTS-02), with the key off or no tail the scratch goes inside the slot (FTS-03), and a tail that cannot be written removes the scratch in the slot before the trace (FTS-04), and no room of the pool goes (FTS-05), and a trace that the write lane refuses keeps the ends of the late scratches for the scan that posts it (FTS-06)', () => {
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

  it.each([true, false])(
    '[FTS-06] a TRACE that the write lane refuses keeps the end of the late scratch, detached %s: the run ends once and a later scan posts that text once (exceptional)',
    async (detachTail) => {
      const bench = await finished(
        ({ deps: { tracker } }) => ({
          detachTail,
          tracker: { ...tracker, ...refusedTrace(tracker) },
        }),
        { operations: { [SCRATCH]: 'MERGE_HEAD' } },
      );
      await tailRun(bench);
      const ended = () => bench.log.events.filter((event) => event.event === 'run-ended');
      expect(removals(bench)).toStrictEqual([WORKTREE]);
      expect(traceOf(bench)).toBe('');
      expect(ended()).toHaveLength(1);
      const pending = await run(bench.files.runs.read(SAMPLE_RUN_DIR, TRACE_PENDING_FILE));
      expect(pending.kind === 'ok' ? pending.value : '').toContain(`worktree kept: ${SCRATCH} (`);
      for (const count of [1, 0]) expect(await recovered(bench)).toBe(count);
      expect(traceOf(bench).match(/^TRACE/gmu)).toHaveLength(1);
      expect(traceOf(bench)).toContain(`worktree kept: ${SCRATCH} (`);
      expect(ended()).toHaveLength(1);
    },
  );
});
