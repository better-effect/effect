import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_MODEL, SAMPLE_RUN, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BODY = 'bodies/0.md';
const PICK = `PICK option=A vendor=claude model=${SAMPLE_MODEL} run=${SAMPLE_RUN} order=1 confidence=high: because`;
const pick: ResultEffect = { kind: 'comment', on: 'issue', marker: 'pick', bodyFile: BODY };
const label: ResultEffect = { kind: 'add-label', label: 'picked-by:claude' };
const DISAGREE = 'bodies/1.md';
const disagree: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'models-disagree',
  bodyFile: DISAGREE,
};
const owner: ResultEffect = { kind: 'add-label', label: 'wait:owner' };

type Written = Record<string, unknown>;

const waiting: Written = { outcome: 'handed-off', releaseReason: 'waiting' };

async function afterPick(): Promise<FinishBench> {
  const seed: FinishSeed = {
    state: 'decide',
    labels: ['stage:decide'],
    effects: [pick, label],
    noReleaseReason: true,
    result: { outcome: 'needs-input', requests: [{ kind: 'issue', number: 7 }] },
  };
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { [BODY]: PICK, [DISAGREE]: 'MODELS DISAGREE: A or B' });
  const first = await runFinish(bench);
  expect(first).toMatchObject({ kind: 'needs-input', pickPosted: true });
  return bench;
}

async function second(bench: FinishBench, patch: Written, effects: readonly ResultEffect[]) {
  const first = bench.input.result;
  const text = JSON.stringify({
    version: 1,
    runId: first.runId,
    step: first.step,
    summary: 'the second result',
    trace: { read: [], offPath: [] },
    ...patch,
    effects,
  });
  await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'result.json', text));
  return runFinish(bench);
}

function picks(bench: FinishBench): number {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).filter((comment) => comment.body.startsWith('PICK'))
    .length;
}

describe('the second result of a decide run: unit tests generated from this BDD description. Given a decide run whose first result did the pick comment and the picked-by label, When the model writes its second result with no effect, Then the runner takes the done effects as implied, the run ends handed-off with waiting and the pick is posted once (FDS-01); When the second result adds an effect, Then the runner reads it as the effects after the done ones and does it (FDS-02); When the second result repeats the done effects unchanged, Then it passes as before and nothing is posted twice (FDS-03); When the second result repeats a done effect changed, Then it is refused with the message that names the done effects (FDS-04); When the second result is an outcome that holds no effect, Then it is refused as before (FDS-05)', () => {
  it('[FDS-01] a second result with no effect passes: the done pick and label are implied and the pick is posted once (valid)', async () => {
    const bench = await afterPick();
    const end = await second(bench, waiting, []);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.followUps).toStrictEqual([]);
    expect(picks(bench)).toBe(1);
  });

  it('[FDS-02] [regression] a second result that holds only new effects is read as the effects after the done ones, and they are done (valid)', async () => {
    const bench = await afterPick();
    const end = await second(bench, waiting, [disagree, owner]);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.followUps).toStrictEqual([]);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
    expect(picks(bench)).toBe(1);
  });

  it('[FDS-03] [regression] a second result that repeats the done effects unchanged passes and posts nothing twice (valid)', async () => {
    const bench = await afterPick();
    const end = await second(bench, waiting, [pick, label, disagree, owner]);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.followUps).toStrictEqual([]);
    expect(picks(bench)).toBe(1);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
  });

  it('[FDS-04] a second result that repeats a done effect changed is refused with the message that names the done effects (invalid)', async () => {
    const bench = await afterPick();
    const changed: ResultEffect = { ...pick, bodyFile: 'bodies/other.md' };
    const end = await second(bench, waiting, [changed, label]);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join('\n')).toContain(
      'effect 0 is already done: keep effects 0..1 unchanged',
    );
    expect(picks(bench)).toBe(1);
  });

  it('[FDS-05] a second result with the outcome failed and an effect is refused as before, and the done effects are not doubled (exceptional)', async () => {
    const bench = await afterPick();
    const end = await second(bench, { outcome: 'failed', releaseReason: 'stopped', cause: 'x' }, [
      owner,
    ]);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join('\n')).toContain('failed carries no effects');
    expect(picks(bench)).toBe(1);
  });
});
