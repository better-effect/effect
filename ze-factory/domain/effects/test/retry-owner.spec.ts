import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';

const ISSUE = SAMPLE_ISSUE;
const OTHER_RUN = 'someone/else/slot@20261218T095500Z';
const note: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'none',
  bodyFile: 'bodies/0.md',
};

function postsOf(bench: ReturnType<typeof seedBench>): number {
  return bench.tracker.calls.filter((call) => call.method === 'postComment').length;
}

function ambiguous(bench: ReturnType<typeof seedBench>, then: () => void): void {
  bench.tracker.before('postComment', then);
  bench.tracker.failNext('postComment', 'ambiguous-write', { applied: false });
}

describe('retry with the owner read: unit tests generated from this BDD description: Given a write whose answer was lost and that the read-back does not find, When the effect would send it again, Then the owner is read first: a lost owner ends the run as ownership-lost with no second write (AMR-01), a verified owner sends the write again (AMR-02), and an owner read that is used up ends the effect without a second write (AMR-03)', () => {
  it('[AMR-01] an ambiguous write that is not found and an owner that is lost ends ownership-lost with no second write (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: [note] });
    ambiguous(bench, () => {
      bench.tracker.addComment(ISSUE, {
        ...claimComment(950, OTHER_RUN),
        author: 'someone',
        createdAt: '2026-12-18T10:00:30Z',
        updatedAt: '2026-12-18T10:00:30Z',
      });
    });
    const end = await runBench(bench, { 'bodies/0.md': 'a note' });
    expect(end).toMatchObject({ kind: 'ownership-lost', index: 0 });
    expect(postsOf(bench)).toBe(1);
  });

  it('[AMR-02] an ambiguous write that is not found and an owner that is verified is sent again (valid)', async () => {
    const bench = seedBench({ state: 'plan', effects: [note] });
    ambiguous(bench, () => undefined);
    const end = await runBench(bench, { 'bodies/0.md': 'a note' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(postsOf(bench)).toBe(2);
  });

  it('[AMR-03] an owner read that is used up ends the effect with no second write (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: [note] });
    ambiguous(bench, () => {
      for (let n = 0; n < 4; n += 1) bench.tracker.failNext('comments', 'outage');
    });
    const end = await runBench(bench, { 'bodies/0.md': 'a note' });
    expect(end).toMatchObject({ kind: 'blocked', cause: 'outage' });
    expect(postsOf(bench)).toBe(1);
  });
});
