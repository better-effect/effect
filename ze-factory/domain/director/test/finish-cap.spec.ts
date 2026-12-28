import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BODY = 'bodies/0.md';
const MAIN = 'm'.repeat(40);
const GOOD = [
  'build-lint  1.0s  ok',
  'affected  1.0s  ok',
  'repository  1.0s  ok',
  'no-stubs  1.0s  ok',
].join('\n');
const openPr: ResultEffect = { kind: 'open-pr', draft: true, bodyFile: BODY };

function seedOf(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'red',
    effects: [{ kind: 'push' }, openPr],
    result: { outcome: 'handed-off', releaseReason: 'waiting' },
    caps: { maxPrs: 1 },
    counters: { prsOpened: 1 },
    rules: [
      { match: ['git', 'rev-list'] },
      { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
      { match: ['pnpm', 'preflight'], output: { stdout: GOOD } },
      { match: ['pnpm', 'nx'] },
    ],
    git: {
      remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
      ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
    },
    ...patch,
  };
}

async function finished(seed: FinishSeed) {
  const bench: FinishBench = finishBench(seed);
  await prepareFiles(bench, seed, { [BODY]: `Closes #${String(SAMPLE_ISSUE)}` });
  const end = await runFinish(bench);
  return { bench, end };
}

function traceOf(bench: FinishBench): string {
  return (
    bench.tracker
      .commentsOf(SAMPLE_ISSUE)
      .map((comment) => comment.body)
      .find((body) => body.startsWith('TRACE')) ?? ''
  );
}

describe('finish pr cap: unit tests generated from this BDD description: Given a result with a push and an open-pr effect and a start with --max-prs 1 that has opened 1, When the finish runs, Then no gate runs, nothing is pushed, the run ends stopped with pr-cap and the class cap-stop and the worktree is kept (CAP-01); When the cap is reached between the push and the open-pr (a race of two slots), Then the run ends stopped with pr-cap and the push stays done (CAP-02); When the open-pr effect is already done, Then the cap does not stop the run (CAP-03)', () => {
  it('[CAP-01] a cap that is reached stops the run before the gates, with the class cap-stop and the worktree kept (valid)', async () => {
    const { bench, end } = await finished(seedOf());
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'stopped' } });
    expect(bench.queued).toStrictEqual([]);
    expect(bench.exec.calls.some((call) => call.args.includes('preflight'))).toBe(false);
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(traceOf(bench)).toContain('cause: pr-cap');
    expect(traceOf(bench)).toContain('class=cap-stop');
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
  });

  it('[CAP-02] a cap that is reached at write time ends the run stopped with pr-cap and the push stays done (exceptional)', async () => {
    const seed = seedOf({ counters: { prsOpened: 0 } });
    const bench: FinishBench = finishBench(seed);
    await prepareFiles(bench, seed, { [BODY]: `Closes #${String(SAMPLE_ISSUE)}` });
    const state = bench.deps.state;
    const racing = {
      ...bench.deps,
      state: {
        ...state,
        get: () => {
          const now = state.get();
          return bench.git.shaPushes.length > 0
            ? { ...now, counters: { ...now.counters, prsOpened: 1 } }
            : now;
        },
      },
    };
    const outcome = await run(
      finishRun(racing, { slot: bench.input.slot, from: 'result', stopping: 'none' }),
    );
    expect(outcome).toMatchObject({ kind: 'ok', value: { kind: 'finished' } });
    expect(bench.git.shaPushes).toHaveLength(1);
    expect(traceOf(bench)).toContain('cause: pr-cap');
    expect(traceOf(bench)).toContain('outcome=stopped');
  });

  it('[CAP-03] an open-pr effect that is already done does not trigger the cap (valid)', async () => {
    const { bench, end } = await finished(seedOf({ run: { effectsDone: 2 } }));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(traceOf(bench)).not.toContain('pr-cap');
  });
});
