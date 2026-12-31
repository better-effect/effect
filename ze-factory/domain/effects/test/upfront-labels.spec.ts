import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { labelsAfter } from '../src/effect-labels.ts';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { BenchSeed } from '../src/testkit/effects-bench.ts';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { writes } from './review-kit.ts';

const PULL = 7;
const VERDICT = `VERDICT: APPROVED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;
const WAIT: ResultEffect = { kind: 'add-label', label: 'wait:owner' };
const QUEUE: ResultEffect = { kind: 'queue-pr' };

function mergeSeed(effects: readonly ResultEffect[], patch: BenchSeed = {}): BenchSeed {
  return {
    state: 'merge',
    effects,
    pulls: [
      {
        number: PULL,
        title: 't',
        url: `https://github.com/b/e/pull/${String(PULL)}`,
        body: `Closes #${String(SAMPLE_ISSUE)}`,
        draft: false,
        state: 'open',
        mergeable: 'MERGEABLE',
        mergeState: 'clean',
        branch: `issue-${String(SAMPLE_ISSUE)}`,
        headSha: SAMPLE_SHA,
        headRepository: 'octo/repo',
        trusted: true,
        checks: [],
        reviews: [],
        reviewComments: [],
      },
    ],
    comments: [{ ...claimComment(901), body: VERDICT }],
    threads: { [PULL]: 0 },
    decisions: { [PULL]: 'APPROVED' },
    ...patch,
  };
}

describe('upfront label simulation: unit tests generated from this BDD description: Given a result whose earlier effects add or remove a label, When the runner checks a later effect up front, Then the later effect is judged on the labels as the earlier effects leave them, with no write, an earlier label effect never changes the judgement of an effect before it, an effect without a label effect before it is judged on the labels of the item, and a label that is already applied is not simulated twice', () => {
  it('[UPL-01] an add-label before a queue-pr makes the up-front check of the queue-pr see the label, and nothing is written (invalid)', async () => {
    const bench = seedBench(mergeSeed([WAIT, QUEUE]));
    const end = await runBench(bench);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: 'an item that waits on a person is not queued',
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[UPL-02] the queue-pr without a label effect before it is judged on the labels of the item and is written, and an add-label after it changes nothing before it (valid)', async () => {
    const alone = seedBench(mergeSeed([QUEUE]));
    expect(await runBench(alone)).toMatchObject({ kind: 'done', effectsDone: 1 });
    const labelAfter = seedBench(mergeSeed([QUEUE, WAIT]));
    expect(await runBench(labelAfter)).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(labelAfter)).toContain('queuePull');
    expect(writes(labelAfter)).toContain('addLabel');
  });

  it('[UPL-03] a label that the item already holds and that an add-label names again stays one label, and an item that waits on a person refuses the queue-pr on its own labels (valid, invalid)', async () => {
    const bench = seedBench(mergeSeed([QUEUE], { labels: ['stage:merge', 'wait:owner'] }));
    expect(await runBench(bench)).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'an item that waits on a person is not queued',
    });
    expect(labelsAfter(['wait:owner'], [WAIT])).toStrictEqual(['wait:owner']);
  });

  it('[UPL-04] the simulated labels follow the add-label and the remove-label effects in order, and other effects change nothing (valid, exceptional)', () => {
    const remove: ResultEffect = { kind: 'remove-label', label: 'system-change' };
    expect(labelsAfter(['system-change'], [remove])).toStrictEqual([]);
    expect(labelsAfter(['a'], [{ kind: 'add-label', label: 'b' }, remove])).toStrictEqual([
      'a',
      'b',
    ]);
    expect(
      labelsAfter(
        ['system-change'],
        [remove, { kind: 'add-label', label: 'system-change' }, { kind: 'queue-pr' }],
      ),
    ).toStrictEqual(['system-change']);
    expect(labelsAfter(['a'], [])).toStrictEqual(['a']);
  });
});
