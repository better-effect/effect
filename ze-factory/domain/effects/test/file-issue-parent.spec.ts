import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { FailureClass, ResultEffect } from '@better-effect/zf-model';
import { TrackerError } from '@better-effect/zf-model';
import { ledgerOf } from '@better-effect/zf-state';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { BUDGETS, claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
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
const OTHER_RUN = 'someone/else/slot@20261218T095500Z';

function benchOf(effect: ResultEffect = FILE_ISSUE): Bench {
  return seedBench({ state: 'plan', labels: ['stage:plan'], effects: [effect] });
}

function countOf(bench: Bench, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

function phasesOf(bench: Bench): readonly string[] {
  return ledgerOf(bench.files.runFiles()[`${bench.runDir}/effects.jsonl`]).map(
    (entry) => entry.phase,
  );
}

function failLink(bench: Bench, cls: FailureClass, times: number): void {
  for (let n = 0; n < times; n += 1) bench.tracker.failNext('addSubIssue', cls);
}

function failLookBack(bench: Bench, times: number): void {
  bench.tracker.failNext('fileIssue', 'ambiguous-write', { applied: true });
  bench.tracker.before('fileIssue', () => {
    for (let n = 0; n < times; n += 1) bench.tracker.failNext('issuesCreatedBy', 'outage');
  });
}

function refusing(bench: Bench, message: string): Bench {
  const error = new TrackerError({
    message,
    class: 'invalid-transition',
    status: 422,
    write: true,
  });
  const tracker = {
    ...bench.deps.tracker,
    addSubIssue: () => async () => Promise.resolve({ kind: 'failure' as const, error }),
  };
  return { ...bench, deps: { ...bench.deps, tracker } };
}

function refusals(bench: Bench): number {
  return bench.log.events.filter((event) => event.event === 'parent-link-refused').length;
}

describe('the parent link of a filed issue: unit tests generated from this BDD description: Given a file-issue with a parent, When the issue is created and only the link fails, Then the runner tries the link alone and files no second issue (FPL-01), the ledger holds a line for the filed issue before the link (FPL-02), a link that never lands ends the run by its class and the next apply goes on with the link (FPL-03), a link that the tracker refuses for good leaves the effect done with one event (FPL-04), a link that stands already is done with no event (FPL-05), a lost owner stops the link (FPL-06), a crash between the create and its line links the found issue (FPL-07), an issue with no parent gets no link and no line (FPL-08), a read-back that fails is tried again and files no second issue (FPL-09), and a read-back that never answers ends the run with no second issue, and the next apply reads again (FPL-10)', () => {
  for (const cls of ['rate-limited', 'outage', 'ambiguous-write'] as const) {
    it(`[FPL-01] a link that fails with ${cls} is tried again alone, and one issue exists (exceptional)`, async () => {
      const bench = benchOf();
      failLink(bench, cls, 1);
      expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
      expect(countOf(bench, 'fileIssue')).toBe(1);
      expect(countOf(bench, 'addSubIssue')).toBe(2);
    });
  }

  it('[FPL-02] the ledger holds the lines intent, filed and done, and the filed line names the issue (valid)', async () => {
    const bench = benchOf();
    let atLink: readonly string[] = [];
    bench.tracker.before('addSubIssue', () => {
      atLink = phasesOf(bench);
    });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done' });
    expect(atLink).toStrictEqual(['intent', 'filed']);
    expect(phasesOf(bench)).toStrictEqual(['intent', 'filed', 'done']);
    const text = bench.files.runFiles()[`${bench.runDir}/effects.jsonl`];
    expect(ledgerOf(text)[1]?.receipt).toMatchObject({ key: 'f1' });
    expect(ledgerOf(text)[1]?.receipt.issue).toBeGreaterThan(0);
  });

  it('[FPL-03] a link whose retries are used up ends the run by its class, and the next apply links the same issue (exceptional)', async () => {
    const bench = benchOf();
    failLink(bench, 'rate-limited', BUDGETS['rate-limited']);
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'kept', cause: 'rate-limited' });
    expect(end.kind === 'kept' ? end.retry : '').toContain('rate-limited link-parent attempt 3');
    expect(phasesOf(bench)).toStrictEqual(['intent', 'filed']);
    bench.attempts.clear(SAMPLE_ISSUE, 'link-parent-0');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(countOf(bench, 'fileIssue')).toBe(1);
    expect(phasesOf(bench)).toStrictEqual(['intent', 'filed', 'done']);
  });

  it('[FPL-04] a link that the tracker refuses for good leaves the effect done, with one event that names the issue and the parent (invalid)', async () => {
    const bench = refusing(benchOf(), 'the parent holds 100 sub-issues');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(countOf(bench, 'fileIssue')).toBe(1);
    expect(refusals(bench)).toBe(1);
    expect(bench.attempts.counts()).toStrictEqual({});
  });

  it('[FPL-05] a refusal that says that the link stands already is done with no event (exceptional)', async () => {
    const bench = refusing(benchOf(), 'gh: Issue may not contain duplicate sub-issues (HTTP 422)');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done' });
    expect(refusals(bench)).toBe(0);
  });

  it('[FPL-06] [regression] an owner that is lost before the second try of the link ends ownership-lost with no second link and no second issue (exceptional)', async () => {
    const bench = benchOf();
    bench.tracker.before('addSubIssue', () => {
      bench.tracker.addComment(SAMPLE_ISSUE, {
        ...claimComment(950, OTHER_RUN),
        createdAt: '2026-12-18T10:00:30Z',
        updatedAt: '2026-12-18T10:00:30Z',
      });
    });
    failLink(bench, 'outage', 1);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'ownership-lost', index: 0 });
    expect(countOf(bench, 'addSubIssue')).toBe(1);
    expect(countOf(bench, 'fileIssue')).toBe(1);
  });

  it('[FPL-07] a crash after the create and before the filed line: the next apply finds the issue, links it and files no second one (exceptional)', async () => {
    const bench = benchOf();
    failLink(bench, 'permission-denied', 1);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'blocked' });
    const file = `${bench.runDir}/effects.jsonl`;
    const [intent = ''] = (bench.files.runFiles()[file] ?? '').split('\n');
    await run(bench.files.runs.write(bench.runDir, 'effects.jsonl', `${intent}\n`));
    expect(phasesOf(bench)).toStrictEqual(['intent']);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(countOf(bench, 'fileIssue')).toBe(1);
    expect(countOf(bench, 'addSubIssue')).toBe(2);
  });

  it('[FPL-08] [regression] an issue with no parent gets no link and no filed line (valid)', async () => {
    const bench = benchOf({
      kind: 'file-issue',
      id: 'f1',
      title: 'A follow-up',
      bodyFile: 'b.md',
      labels: [],
    });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done' });
    expect(countOf(bench, 'addSubIssue')).toBe(0);
    expect(phasesOf(bench)).toStrictEqual(['intent', 'done']);
  });

  it('[FPL-09] a create with a lost answer whose read-back fails twice is found by the third read and is not sent again (exceptional)', async () => {
    const bench = benchOf();
    failLookBack(bench, 2);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(countOf(bench, 'fileIssue')).toBe(1);
    expect(countOf(bench, 'addSubIssue')).toBe(1);
  });

  it('[FPL-10] a read-back that fails until its budget is used up ends kept with one create, a restart whose read-back fails ends the same way, and the next apply finds the issue (exceptional)', async () => {
    const bench = benchOf();
    failLookBack(bench, BUDGETS.outage);
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'kept', cause: 'outage' });
    expect(end.kind === 'kept' ? end.detail : '').toContain('the read-back failed');
    expect(phasesOf(bench)).toStrictEqual(['intent']);
    bench.tracker.before('issuesCreatedBy', () => {
      for (let n = 0; n < BUDGETS.outage; n += 1)
        bench.tracker.failNext('issuesCreatedBy', 'outage');
    });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'kept', cause: 'outage' });
    expect(phasesOf(bench)).toStrictEqual(['intent']);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(countOf(bench, 'fileIssue')).toBe(1);
    expect(phasesOf(bench)).toStrictEqual(['intent', 'filed', 'done']);
  });
});
