import path from 'node:path';
import { panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE, SAMPLE_RUN, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { MADE_FILE, madeOrderOf } from '../src/finish-made.ts';
import { heldOf } from '../src/finish-common.ts';
import { MAX_GATE_ROUNDS, MAX_INPUT_ROUNDS } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { MadeResult } from '../src/finish-types.ts';

const MADE: MadeResult = {
  outcome: 'blocked',
  releaseReason: 'blocked',
  effects: [
    { kind: 'add-label', label: 'wait:owner' },
    { kind: 'add-label', label: 'picked-by:claude' },
  ],
  routeLine: 'blocked by a dependency',
  read: ['ai-sdlc/routes/x.md'],
};
const SEED: FinishSeed = { state: 'decide', labels: ['stage:decide'], noOrder: true };

function traces(bench: FinishBench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('TRACE'));
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  return bench;
}

describe('finish made resume: unit tests generated from this BDD description: Given a run that a person or the runner finishes with a result that no model wrote, When the finish crashes after the first effect and starts again from the result, Then the made result comes back from made.json, the done effect is skipped and one TRACE is posted (MAD-01); When the finish does not crash, Then it writes made.json and ends as before (MAD-02); Given a made.json of another run, Then it is ignored and the run ends work-order-missing (MAD-03); Given a made.json or a work-order.json that is a link or a FIFO, Then the runner reads it as absent and the run ends work-order-missing (MAD-04, MAD-05)', () => {
  it('[MAD-01] a crash after effect 0 of a made result resumes from made.json at effect 1 and posts one TRACE (exceptional)', async () => {
    const bench = await started(SEED);
    let crashed = false;
    bench.tracker.before('addLabel', () => undefined);
    bench.tracker.before('addLabel', () => {
      crashed = true;
      panic('crash');
    });
    await runFinish(bench, { from: 'made', made: MADE });
    expect(crashed).toBe(true);
    for (let again = 0; again < 3; again += 1) {
      const end = await runFinish(bench);
      if (end.kind === 'finished') break;
    }
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual([
      'stage:decide',
      'wait:owner',
      'picked-by:claude',
    ]);
    expect(traces(bench)).toHaveLength(1);
    expect(traces(bench)[0]).toContain('route: blocked by a dependency');
  });

  it('[MAD-02] a made run with no crash writes made.json and ends as before (valid)', async () => {
    const bench = await started(SEED);
    const end = await runFinish(bench, { from: 'made', made: MADE });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'blocked' } });
    const text = await run(bench.files.runs.read(SAMPLE_RUN_DIR, MADE_FILE));
    expect(text).toStrictEqual({
      kind: 'ok',
      value: JSON.stringify({ version: 1, runId: SAMPLE_RUN, made: MADE }),
    });
    expect(traces(bench)).toHaveLength(1);
  });

  it('[MAD-03] a made.json of another run is ignored and the run ends work-order-missing (invalid)', async () => {
    const bench = await started(SEED);
    await run(
      bench.files.runs.write(
        SAMPLE_RUN_DIR,
        MADE_FILE,
        JSON.stringify({ version: 1, runId: 'other/run@1', made: MADE }),
      ),
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traces(bench)[0]).toContain('cause: work-order-missing');
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:decide']);
  });

  it('[MAD-04] a made.json that is a link is read as absent and the run ends work-order-missing (invalid)', async () => {
    const seed: FinishSeed = {
      ...SEED,
      special: { [path.join(SAMPLE_RUN_DIR, MADE_FILE)]: 'link' },
    };
    const bench = await started(seed);
    await run(
      bench.files.runs.write(
        SAMPLE_RUN_DIR,
        MADE_FILE,
        JSON.stringify({ version: 1, runId: SAMPLE_RUN, made: MADE }),
      ),
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traces(bench)[0]).toContain('cause: work-order-missing');
  });

  it('[MAD-05] a work-order.json that is a FIFO is read as absent and the run ends work-order-missing (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'decide',
      labels: ['stage:decide'],
      special: { [path.join(SAMPLE_RUN_DIR, 'work-order.json')]: 'fifo' },
    };
    const bench = await started(seed);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traces(bench)[0]).toContain('cause: work-order-missing');
  });

  it('[MAD-06] the order made for a made result reads its round limits from the shared constants (valid)', async () => {
    const bench = await started(SEED);
    const held = heldOf(bench.deps, bench.input.slot) ?? panic(new Error('no held run'));
    const order = madeOrderOf(bench.deps, held, MADE);
    expect(order?.limits).toStrictEqual({
      inputRounds: MAX_INPUT_ROUNDS,
      gateRounds: MAX_GATE_ROUNDS,
    });
  });
});
