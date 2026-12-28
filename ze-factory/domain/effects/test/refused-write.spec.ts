import { describe, expect, it } from '@rstest/core';
import { ledgerOf } from '@better-effect/zf-state';
import { TrackerError } from '@better-effect/zf-model';
import type { ResultEffect } from '@better-effect/zf-model';
import { BUDGETS, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { detailOf } from '../src/effect-detail.ts';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';

const BODY = 'b.md';
const FILE_ISSUE: ResultEffect = {
  kind: 'file-issue',
  id: 'f1',
  title: 'A follow-up',
  bodyFile: BODY,
  labels: ['priority:P2', 'scope:ai-sdlc'],
  parent: SAMPLE_ISSUE,
};
const REPAIRED: ResultEffect = { ...FILE_ISSUE, labels: ['priority:P2'] };
const waitOwner: ResultEffect = { kind: 'add-label', label: 'wait:owner' };

function fileIssuesOf(bench: Bench): number {
  return bench.tracker.calls.filter((call) => call.method === 'fileIssue').length;
}

function intentsOf(bench: Bench): number {
  return ledgerOf(bench.files.runFiles()[`${bench.runDir}/effects.jsonl`]).filter(
    (entry) => entry.phase === 'intent',
  ).length;
}

describe('a definite refusal of a write: unit tests generated from this BDD description: Given a file-issue that the tracker refuses for good, such as a label that does not exist, When the retries of its class are used up, Then the effect is refused with the text of the tracker so that the model can send it again, the intent of the ledger is dropped and a changed effect is written once (RFW-01), the same class on another effect still ends the run as failed and carries the text (RFW-02), and a failure that ends a run carries the first line of the tracker error, cut to 300 characters (RFW-03 and RFW-04)', () => {
  it('[RFW-01] a refused file-issue ends refused with the text of the tracker, and the changed effect is then written once (valid)', async () => {
    const bench = seedBench({ state: 'plan', labels: ['stage:plan'], effects: [FILE_ISSUE] });
    bench.tracker.failNext('fileIssue', 'invalid-transition');
    const end = await runBench(bench, { [BODY]: 'The follow-up body.' });
    expect(end).toMatchObject({ kind: 'refused', index: 0 });
    const why = end.kind === 'refused' ? end.why : '';
    expect(why).toContain('invalid-transition');
    expect(why).toContain('nothing was written');
    expect(intentsOf(bench)).toBe(0);
    const again: Bench = {
      ...bench,
      input: { ...bench.input, result: { ...bench.input.result, effects: [REPAIRED] } },
    };
    expect(await runBench(again, { [BODY]: 'The follow-up body.' })).toMatchObject({
      kind: 'done',
      effectsDone: 1,
    });
    expect(fileIssuesOf(bench)).toBe(2);
  });

  it('[RFW-02] an invalid-transition of another effect still ends failed with its stop line, and the end carries the text of the tracker (invalid)', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects: [waitOwner] });
    bench.tracker.failNext('addLabel', 'invalid-transition');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'failed', cause: 'invalid-transition' });
    expect(end.kind === 'failed' ? end.stop : '').toContain('stop in transitions');
    expect(end.kind === 'failed' ? end.detail : '').toContain('invalid-transition');
  });

  it('[RFW-03] a write that stays ambiguous ends the run with the text of the tracker error in the end (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', labels: ['stage:plan'], effects: [FILE_ISSUE] });
    for (let n = 0; n <= BUDGETS['ambiguous-write'] + 1; n += 1) {
      bench.tracker.failNext('fileIssue', 'ambiguous-write');
    }
    const end = await runBench(bench, { [BODY]: 'The follow-up body.' });
    expect(end.kind).not.toBe('refused');
    expect(end.kind === 'blocked' || end.kind === 'failed-no-write' ? end.detail : '').toContain(
      'ambiguous-write',
    );
  });

  it('[RFW-04] the detail is the first line of the error, trimmed and cut to 300 characters, and an empty message gives an empty detail (exceptional)', () => {
    const error = (message: string): TrackerError =>
      new TrackerError({ message, class: 'ambiguous-write', status: undefined, write: true });
    expect(detailOf(error(`  first line\nsecond line`))).toBe('first line');
    expect(detailOf(error('x'.repeat(500)))).toHaveLength(300);
    expect(detailOf(error(''))).toBe('');
  });
});
