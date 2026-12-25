import { err, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { TrackerError } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import type { FinishDeps, FinishResult } from '../src/finish-types.ts';
import { finishBench, prepareFiles } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const SEED: FinishSeed = {
  state: 'decide',
  labels: ['stage:decide'],
  effects: [{ kind: 'add-label', label: 'wait:owner' }],
  result: { outcome: 'completed', releaseReason: 'done' },
};

async function started(): Promise<FinishBench> {
  const bench = finishBench(SEED);
  await prepareFiles(bench, SEED);
  return bench;
}

function failing(
  bench: FinishBench,
  method: 'postComment' | 'addLabel',
  cls: FailureClass,
  refused: TrackerError['refused'],
): FinishDeps {
  const { tracker } = bench.deps;
  const error = new TrackerError({
    message: 'not now',
    class: cls,
    status: undefined,
    write: true,
    retryAfterMs: 60_000,
    refused,
  });
  const fail = () => async () => Promise.resolve(err(error));
  const denied = () => async () =>
    Promise.resolve(
      err(
        new TrackerError({
          message: 'denied',
          class: 'permission-denied',
          status: undefined,
          write: true,
        }),
      ),
    );
  let labels = 0;
  const addLabel = (n: number, label: string) => {
    labels += 1;
    if (labels === 1) return denied();
    return method === 'addLabel' ? fail() : tracker.addLabel(n, label);
  };
  const postComment =
    method === 'postComment'
      ? (n: number, body: string) =>
          body.startsWith('QUESTION') ? fail() : tracker.postComment(n, body)
      : tracker.postComment;
  return { ...bench.deps, tracker: { ...tracker, addLabel, postComment } };
}

async function finish(bench: FinishBench, deps: FinishDeps): Promise<FinishResult | undefined> {
  const done = await run(
    finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none' }),
  );
  return done.kind === 'ok' ? done.value : undefined;
}

function questions(bench: FinishBench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('QUESTION'));
}

describe('finish permission notice: unit tests generated from this BDD description: Given a run whose write the tracker refuses for a missing permission, When the write lane refuses the QUESTION comment or its label, Then the finish waits and the next finish sends what is missing (FNR-01) with no second comment (FNR-02); When the comment fails for another cause, Then the run ends as blocked with no wait (FNR-03)', () => {
  it('[FNR-01] a refused QUESTION comment makes the finish wait, and the next finish posts it (exceptional)', async () => {
    const bench = await started();
    const first = await finish(bench, failing(bench, 'postComment', 'rate-limited', 'lane'));
    expect(first).toMatchObject({ kind: 'wait', why: 'rate-limited' });
    expect(questions(bench)).toStrictEqual([]);
    await finish(bench, failing(bench, 'addLabel', 'outage', undefined));
    expect(questions(bench)).toHaveLength(1);
  });

  it('[FNR-02] a refused label after a sent comment posts no second comment (valid)', async () => {
    const bench = await started();
    const first = await finish(bench, failing(bench, 'addLabel', 'rate-limited', 'lane'));
    expect(first).toMatchObject({ kind: 'wait' });
    const second = await finish(bench, failing(bench, 'addLabel', 'outage', undefined));
    expect(second).toMatchObject({ kind: 'finished', summary: { outcome: 'blocked' } });
    expect(questions(bench)).toHaveLength(1);
  });

  it('[FNR-03] a comment that fails for another cause ends the run as blocked (invalid)', async () => {
    const bench = await started();
    const end = await finish(bench, failing(bench, 'postComment', 'outage', undefined));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'blocked' } });
  });
});
