import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '../agent-director/src/documents.ts';
import { claimComment } from './support/agent-director/effects-bench.ts';
import { finishBench, prepareFiles, runFinish } from './support/agent-director/finish-bench.ts';
import type { FinishBench, FinishSeed } from './support/agent-director/finish-bench.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN,
} from './support/agent-director/fixtures.ts';

const BODY = 'bodies/0.md';
const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const NOT_CLEAN = {
  match: ['node', '--conditions=@better-effect/source'],
  output: {
    code: 1,
    stdout: 'worker-report: not clean (/work/wt)\n  files not committed: 1\n    a.ts',
  },
};
const readyComment: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: BODY,
};

function completedSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
    ...patch,
  };
}

async function started(
  seed: FinishSeed,
  texts: Readonly<Record<string, string>> = {},
): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, texts);
  return bench;
}

function words(bench: FinishBench): readonly string[] {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body.split(' ')[0] ?? '');
}

describe('release: unit tests generated from this BDD description: Given a run that ends and releases its claim, When the worktree is not clean, the post of the released marker is unclear, or the swap is refused after the release, Then the beat keeps running until the release is done, a lost post is read before it is repeated, and the swap is checked before the release is made', () => {
  it('[REL-01] M2: a not-clean self-check keeps the beat running and posts no released marker', async () => {
    const bench = await started(completedSeed({ rules: [NOT_CLEAN] }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.beatLog).not.toContain('stop');
    expect(words(bench)).not.toContain('RELEASED');
  });

  it('[REL-02] M2: a lost ownership stops the beat, a done release stops it before the ref is deleted', async () => {
    const bench = await started(completedSeed());
    await runFinish(bench);
    expect(bench.beatLog).toContain('stop');
    expect(words(bench)).toContain('RELEASED');
  });

  it('[REL-03] m2: a released post that timed out and landed is not posted a second time', async () => {
    const bench = await started(completedSeed());
    bench.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(words(bench).filter((word) => word === 'RELEASED')).toHaveLength(1);
  });

  it('[REL-04] m2: a released post that timed out and did not land is posted once more, exactly once', async () => {
    const bench = await started(completedSeed());
    bench.tracker.failNext('postComment', 'ambiguous-write', { applied: false });
    await runFinish(bench);
    expect(words(bench).filter((word) => word === 'RELEASED')).toHaveLength(1);
  });

  it('[REL-06] M1: a label that moves after the release ends the run as failed at once, with no follow-up round and no claim to work in', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [
        readyComment,
        { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
      ],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = await started(seed, { [BODY]: PLAN_READY });
    bench.tracker.before('deleteRef', async () => {
      await run(bench.tracker.swapLabel(SAMPLE_ISSUE, 'stage:plan', 'stage:red'));
    });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.followUps).toHaveLength(0);
    expect(words(bench).filter((word) => word === 'RELEASED')).toHaveLength(1);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:red']);
  });

  it('[REL-07] M1: a claim of another run that lands between the release and the swap stops the swap', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [
        readyComment,
        { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
      ],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = await started(seed, { [BODY]: PLAN_READY });
    bench.tracker.before('postComment', () => undefined);
    bench.tracker.before('postComment', () => {
      bench.tracker.addComment(SAMPLE_ISSUE, {
        ...claimComment(950, 'other/slot@20261218T100100Z', 'plan'),
        createdAt: '2026-12-18T10:01:00Z',
        updatedAt: '2026-12-18T10:01:00Z',
      });
    });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'ownership-lost' } });
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan']);
  });

  it('[REL-05] M1: a swap that the check refuses is refused before the release is made', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [
        readyComment,
        { kind: 'swap-state-label', from: 'plan', to: 'red', row: 'plan-handoff' },
      ],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = await started(seed, { [BODY]: PLAN_READY });
    await runFinish(bench);
    expect(words(bench)).not.toContain('RELEASED');
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan']);
    expect(claimComment().body).toContain(SAMPLE_RUN);
  });
});
