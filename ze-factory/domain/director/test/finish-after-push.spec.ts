import { describe, expect, it } from '@rstest/core';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_ISSUE, SAMPLE_SHA } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const SELF = ['node', '--conditions=@better-effect/source'];
const MAIN = 'm'.repeat(40);
const CLEAN = { code: 0, stdout: 'worker-report: clean' };
const NEW_COMMIT = {
  code: 1,
  stdout: 'worker-report: not clean (/work/wt)\n  commits not pushed: 1',
};
const NEW_FILE = {
  code: 1,
  stdout: 'worker-report: not clean (/work/wt)\n  files not committed: 1\n    late.ts',
};
const GATE_RULES: readonly ExecRule[] = [
  { match: ['git', 'rev-list'] },
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: [
        'build-lint  1.0s  ok',
        'affected  1.0s  ok',
        'repository  1.0s  ok',
        'no-stubs  1.0s  ok',
      ].join('\n'),
    },
  },
  { match: ['pnpm', 'nx'] },
];

function pushSeed(later: Partial<{ code: number; stdout: string }>): FinishSeed {
  return {
    state: 'green',
    effects: GREEN_HANDOFF,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [...GATE_RULES, { match: SELF, outputs: [CLEAN, later] }],
    git: {
      remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
      ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
    },
  };
}

async function finished(seed: FinishSeed) {
  const bench: FinishBench = finishBench(seed);
  await prepareFiles(bench, seed, GREEN_READY_BODIES);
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

describe('finish after the push: unit tests generated from this BDD description: Given a result whose push effect is done, When the worktree gets a new commit before the release, Then the run ends failed with release-not-clean-after-push, no follow-up and no round (FAP-01); When the worktree only has an uncommitted file, Then the model still gets a follow-up that counts as a round (FAP-02); When the tree is clean, Then the claim is released (FAP-03)', () => {
  it('[FAP-01] a new commit after the done push ends the run as release-not-clean-after-push with no follow-up and the worktree kept (exceptional)', async () => {
    const { bench, end } = await finished(pushSeed(NEW_COMMIT));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.git.shaPushes).toHaveLength(1);
    expect(bench.followUps).toStrictEqual([]);
    expect(traceOf(bench)).toContain('cause: release-not-clean-after-push');
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
  });

  it('[FAP-02] an uncommitted file after the done push still gets a follow-up that counts a round (invalid)', async () => {
    const { bench, end } = await finished(pushSeed(NEW_FILE));
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps).toHaveLength(1);
    expect(bench.followUps[0]?.lines[0]).toContain('Do not run `git push`: the runner pushes.');
    expect(bench.cell.get().slots[0]?.run?.gateRounds).toBe(1);
  });

  it('[FAP-03] a clean tree after the done push releases the claim (valid)', async () => {
    const { bench, end } = await finished(pushSeed(CLEAN));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(
      bench.tracker.commentsOf(SAMPLE_ISSUE).some((comment) => comment.body.startsWith('RELEASED')),
    ).toBe(true);
  });
});
