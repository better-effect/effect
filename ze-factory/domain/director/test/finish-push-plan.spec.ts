import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_ISSUE, SAMPLE_MAIN_CLONE, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const SELF = ['node', '--conditions=@better-effect/source'];
const MAIN = 'm'.repeat(40);
const OTHER = 'e'.repeat(40);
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
  { match: SELF, output: { code: 0, stdout: 'worker-report: clean' } },
];
const note: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'none',
  bodyFile: 'bodies/0.md',
};
const toReview: ResultEffect = {
  kind: 'swap-state-label',
  from: 'red',
  to: 'red-review',
  row: 'red-handoff-swap-repair',
};

function seedOf(patch: FinishSeed): FinishSeed {
  return {
    state: 'green',
    result: { outcome: 'handed-off', releaseReason: 'waiting' },
    rules: GATE_RULES,
    git: {
      remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
      ranges: { [`${SAMPLE_MAIN_CLONE} ${SAMPLE_SHA}..origin/issue-3562`]: 0 },
    },
    ...patch,
  };
}

async function finished(seed: FinishSeed) {
  const bench: FinishBench = finishBench(seed);
  await prepareFiles(bench, seed, { 'bodies/0.md': 'a note' });
  const end = await runFinish(bench);
  return { bench, end };
}

describe('finish push plan: unit tests generated from this BDD description: Given a result with a push effect, When the gates find nothing to push, Then the push is marked done with no write and the effects after it run (FPP-01); When the gates pass, Then the push sends the sha that the gates checked (FPP-02); When the head moves after the gates, Then the result gets a round with the head text and nothing is pushed (FPP-03)', () => {
  it('[FPP-01] a fresh red item with no commits: no push is written and the swap after the push runs (valid)', async () => {
    const { bench, end } = await finished(
      seedOf({
        state: 'red',
        effects: [{ kind: 'push' }, toReview],
        comments: [
          {
            id: 11,
            url: 'u11',
            author: 'octo',
            createdAt: '2026-12-18T10:01:00Z',
            updatedAt: '2026-12-18T10:01:00Z',
            body: `RED READY round=1 worker=octo/mbp/author-1 model=m1 sha=${'a'.repeat(40)}`,
            trusted: true,
          },
        ],
        result: { outcome: 'handed-off', releaseReason: 'handoff' },
        git: {
          remote: { 'origin/main': MAIN },
          ranges: { [`${SAMPLE_MAIN_CLONE} origin/main..${SAMPLE_SHA}`]: 0 },
        },
      }),
    );
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.git.shaPushes).toStrictEqual([]);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('stage:red-review');
  });

  it('[FPP-02] gates that pass on a sha: the push sends that sha (valid)', async () => {
    const { bench, end } = await finished(seedOf({ effects: [{ kind: 'push' }] }));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.git.shaPushes).toStrictEqual([{ sha: SAMPLE_SHA, branch: 'issue-3562' }]);
  });

  it('[FPP-03] a head that moves after the gates gets the round with the head text and no push (invalid)', async () => {
    const heads: Record<string, string> = {};
    const seed = seedOf({
      effects: [note, { kind: 'push' }],
      git: {
        remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
        ranges: { [`${SAMPLE_MAIN_CLONE} ${SAMPLE_SHA}..origin/issue-3562`]: 0 },
        heads,
      },
    });
    const bench: FinishBench = finishBench(seed);
    await prepareFiles(bench, seed, { 'bodies/0.md': 'a note' });
    bench.tracker.before('postComment', () => {
      heads[WORKTREE] = OTHER;
    });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines[0]).toContain(
      `the worktree head moved after the gates passed: ${SAMPLE_SHA} to ${OTHER}`,
    );
    expect(bench.git.shaPushes).toStrictEqual([]);
  });
});
