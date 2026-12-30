import { describe, expect, it } from '@rstest/core';
import type { FailureClass, ResultEffect } from '@better-effect/zf-model';
import { ledgerOf } from '@better-effect/zf-state';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { BUDGETS, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const BODIES = { 'b.md': 'The follow-up body.' };
const FILE_ISSUE: ResultEffect = {
  kind: 'file-issue',
  id: 'f1',
  title: 'A follow-up',
  bodyFile: 'b.md',
  labels: [],
  parent: SAMPLE_ISSUE,
};
const NOTE: ResultEffect = { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'b.md' };

function benchOf(effect: ResultEffect): Bench {
  return seedBench({ state: 'plan', effects: [effect] });
}

function countOf(bench: Bench, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

function phasesOf(bench: Bench): readonly string[] {
  const text = bench.files.runFiles()[`${bench.runDir}/effects.jsonl`];
  return ledgerOf(text).map((entry) => entry.phase);
}

function failReads(bench: Bench, cls: FailureClass, times: number): void {
  for (let n = 0; n < times; n += 1) bench.tracker.failNext('issuesCreatedBy', cls);
}

function loseAnswer(bench: Bench, cls: FailureClass, times: number): void {
  bench.tracker.failNext('fileIssue', 'ambiguous-write', { applied: true });
  bench.tracker.before('fileIssue', () => {
    failReads(bench, cls, times);
  });
}

describe('the read-back of a create whose answer was lost', () => {
  for (const cls of ['outage', 'rate-limited'] as const) {
    it(`[LOB-09] a read-back that fails with ${cls} is tried again and finds the issue, and no second issue is filed (exceptional)`, async () => {
      const bench = benchOf(FILE_ISSUE);
      loseAnswer(bench, cls, BUDGETS[cls] - 1);
      expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
      expect(countOf(bench, 'fileIssue')).toBe(1);
      expect(countOf(bench, 'addSubIssue')).toBe(1);
    });
  }

  for (const cls of ['outage', 'rate-limited'] as const) {
    it(`[LOB-10] a read-back that uses up its budget with ${cls} keeps the run, and each next apply reads before it writes (exceptional)`, async () => {
      const bench = benchOf(FILE_ISSUE);
      loseAnswer(bench, cls, BUDGETS[cls]);
      const end = await runBench(bench, BODIES);
      expect(end).toMatchObject({ kind: 'kept', index: 0, cause: cls });
      expect(end.kind === 'kept' ? end.detail : '').toContain('the read-back failed');
      expect(end.kind === 'kept' ? end.retry : '').toContain(`${cls} read-back attempt`);
      failReads(bench, cls, BUDGETS[cls]);
      expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'kept', index: 0, cause: cls });
      expect(phasesOf(bench)).toStrictEqual(['intent']);
      expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
      expect(countOf(bench, 'fileIssue')).toBe(1);
      expect(countOf(bench, 'addSubIssue')).toBe(1);
      expect(phasesOf(bench)).toStrictEqual(['intent', 'done', 'linked']);
    });
  }

  it('[LOB-11] a read-back that fails with a class that no wait repairs ends the run failed, and no second issue is filed (invalid)', async () => {
    const bench = benchOf(FILE_ISSUE);
    loseAnswer(bench, 'permission-denied', BUDGETS['permission-denied']);
    expect(await runBench(bench, BODIES)).toMatchObject({
      kind: 'failed',
      index: 0,
      cause: 'snapshot-unreadable',
    });
    expect(countOf(bench, 'fileIssue')).toBe(1);
    expect(phasesOf(bench)).toStrictEqual(['intent']);
  });

  it('[LOB-12] a comment whose read-back fails once is found by the next read and is not posted again (exceptional)', async () => {
    const bench = benchOf(NOTE);
    bench.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    bench.tracker.before('postComment', () => {
      bench.tracker.failNext('comments', 'outage');
    });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(countOf(bench, 'postComment')).toBe(1);
  });

  it('[LOB-13] [regression] a read-back that answers and lists no issue sends the create again (valid)', async () => {
    const bench = benchOf(FILE_ISSUE);
    bench.tracker.failNext('fileIssue', 'ambiguous-write', { applied: false });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(countOf(bench, 'fileIssue')).toBe(2);
    expect(countOf(bench, 'addSubIssue')).toBe(1);
  });

  it('[LOB-14] [regression] an owner read that uses up its budget after a read-back that lists no issue ends the effect with no second create (exceptional)', async () => {
    const bench = benchOf(FILE_ISSUE);
    bench.tracker.failNext('fileIssue', 'ambiguous-write', { applied: false });
    bench.tracker.before('fileIssue', () => {
      for (let n = 0; n < 4; n += 1) bench.tracker.failNext('comments', 'outage');
    });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'kept', cause: 'outage' });
    expect(countOf(bench, 'fileIssue')).toBe(1);
  });
});
