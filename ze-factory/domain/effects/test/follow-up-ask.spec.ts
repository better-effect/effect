import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_REPOSITORY, sampleIssue } from '@better-effect/zf-testkit';
import { FOLLOW_UPS_ASKED_FILE } from '../src/follow-up-ask.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench, BenchSeed } from '../src/testkit/effects-bench.ts';

const OLD = 4400;
const BODIES = { 'b.md': 'The follow-up body.' };
const FILE: ResultEffect = {
  kind: 'file-issue',
  id: 'f1',
  title: 'A second follow-up',
  bodyFile: 'b.md',
  labels: [],
  parent: SAMPLE_ISSUE,
};

function approved(text: string, trusted = true): TrackerComment {
  return {
    id: 100,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(SAMPLE_ISSUE)}#issuecomment-100`,
    author: 'octo',
    createdAt: '2026-12-18T08:00:00Z',
    updatedAt: '2026-12-18T08:00:00Z',
    body: `VERDICT: APPROVED\nROUND: 1\nstage=plan-review round=1 reviewer=r model=m sha=-\n\n${text}`,
    trusted,
  };
}

function benchOf(
  effects: readonly ResultEffect[],
  seed: BenchSeed = {},
  verdictForm = true,
): Bench {
  const bench = seedBench({
    state: 'red-review',
    effects,
    comments: [approved(`[follow-up #${String(OLD)}] a count is wrong`)],
    otherIssues: [sampleIssue({ number: OLD, title: 'The first follow-up' })],
    ...seed,
  });
  return { ...bench, deps: { ...bench.deps, verdictForm } };
}

function filed(bench: Bench): number {
  return bench.tracker.calls.filter((call) => call.method === 'fileIssue').length;
}

describe('one question before a second follow-up issue of an item', () => {
  it('[FUA-01] an open follow-up of an earlier verdict is named once, and nothing is written (invalid)', async () => {
    const bench = benchOf([FILE]);
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'refused', index: 0 });
    const why = end.kind === 'refused' ? end.why : '';
    expect(why).toContain(`#${String(OLD)} "The first follow-up"`);
    expect(why).toContain('Name the finding that is new, or remove the effect');
    expect(filed(bench)).toBe(0);
  });

  it('[FUA-02] the same effect sent again is written: the runner asks once in a run (valid)', async () => {
    const bench = benchOf([FILE]);
    await runBench(bench, BODIES);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(filed(bench)).toBe(1);
  });

  it('[FUA-03] a closed follow-up, no mark, an untrusted comment, another parent, no parent and a decision issue ask nothing (valid)', async () => {
    const closed = sampleIssue({ number: OLD, title: 'x', state: 'closed' });
    const other = sampleIssue({ number: 5, title: 'epic' });
    const noParent: ResultEffect = {
      kind: 'file-issue',
      id: 'f1',
      title: 'A second follow-up',
      bodyFile: 'b.md',
      labels: [],
    };
    const cases: readonly Bench[] = [
      benchOf([FILE], { otherIssues: [closed] }),
      benchOf([FILE], { comments: [approved('no finding')] }),
      benchOf([FILE], { comments: [approved(`[follow-up #${String(OLD)}] a`, false)] }),
      benchOf([{ ...FILE, parent: 5 }], {
        otherIssues: [other, sampleIssue({ number: OLD, title: 'x' })],
      }),
      benchOf([noParent]),
      benchOf([{ ...FILE, labels: ['kind:decision', 'stage:decide'] }]),
    ];
    for (const bench of cases) {
      expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    }
  });

  it('[FUA-04] with the key off no question comes and no file is written (valid)', async () => {
    const bench = benchOf([FILE], {}, false);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(Object.keys(bench.files.runFiles()).join(' ')).not.toContain(FOLLOW_UPS_ASKED_FILE);
  });

  it('[FUA-05] a follow-up that cannot be read asks nothing (exceptional)', async () => {
    const bench = benchOf([FILE], { otherIssues: [] });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
  });

  it('[FUA-06] a refusal of another effect comes first and leaves the question for the next result (exceptional)', async () => {
    const bad: ResultEffect = { kind: 'add-label', label: 'bogus' };
    const bench = benchOf([FILE, bad]);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'refused', index: 1 });
    expect(Object.keys(bench.files.runFiles()).join(' ')).not.toContain(FOLLOW_UPS_ASKED_FILE);
  });
});
