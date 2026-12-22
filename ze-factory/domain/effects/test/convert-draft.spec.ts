import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { readLedger } from '../src/effects.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { BenchSeed } from '../src/testkit/effects-bench.ts';
import { samplePull } from '@better-effect/zf-testkit';

const PR = 7;
const CONVERT: ResultEffect = { kind: 'convert-pr-to-draft' };

function seedOf(patch: BenchSeed = {}): BenchSeed {
  return { state: 'green', pulls: [samplePull(PR)], effects: [CONVERT], ...patch };
}

function converts(bench: ReturnType<typeof seedBench>): number {
  return bench.tracker.calls.filter((call) => call.method === 'convertToDraft').length;
}

describe('convert-pr-to-draft effect: unit tests generated from this BDD description: Given a red or green run with a PR, When the result asks to convert the PR to draft, Then the runner converts a ready PR, counts a draft PR as done with no write, refuses an item with no open PR, and carries a GitHub error to the end of the effect', () => {
  it('[EFCD-01] a ready PR becomes a draft and the effect is done (valid)', async () => {
    const bench = seedBench(seedOf());
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(converts(bench)).toBe(1);
    expect(bench.tracker.pullOf(PR)?.draft).toBe(true);
  });

  it('[EFCD-02] a PR that is already a draft is done with no write, in green and in red (valid)', async () => {
    for (const state of ['green', 'red'] as const) {
      const bench = seedBench(seedOf({ state, pulls: [samplePull(PR, { draft: true })] }));
      const end = await runBench(bench);
      expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
      expect(converts(bench)).toBe(0);
    }
  });

  it('[EFCD-03] a second application of the same result converts once (valid)', async () => {
    const bench = seedBench(seedOf());
    await runBench(bench);
    const again = await runBench(bench);
    expect(again).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(converts(bench)).toBe(1);
  });

  it('[EFCD-04] an item with no PR is refused and nothing is written (invalid)', async () => {
    const bench = seedBench(seedOf({ pulls: [] }));
    const end = await runBench(bench);
    expect(end).toStrictEqual({ kind: 'refused', index: 0, why: 'the item has no pull request' });
    expect(converts(bench)).toBe(0);
  });

  it('[EFCD-05] a PR that is closed is refused (invalid)', async () => {
    const bench = seedBench(
      seedOf({ pulls: [samplePull(PR, { state: 'closed' })], run: { pull: PR } }),
    );
    const end = await runBench(bench);
    expect(end).toStrictEqual({ kind: 'refused', index: 0, why: 'the PR is not open' });
    expect(converts(bench)).toBe(0);
  });

  it('[EFCD-06] an outage of GitHub uses up the budget, ends blocked and leaves the PR as it was (exceptional)', async () => {
    const bench = seedBench(seedOf());
    for (let n = 0; n < 3; n += 1) bench.tracker.failNext('convertToDraft', 'outage');
    const end = await runBench(bench);
    expect(end).toMatchObject({
      kind: 'blocked',
      index: 0,
      cause: 'outage',
      retry: 'retry in handle-a-refused-write: outage convert-pr-to-draft attempt 3 of 3',
    });
    expect(bench.tracker.pullOf(PR)?.draft).toBe(false);
    const ledger = await run(readLedger(bench.files.runs, bench.runDir));
    expect(ledger.kind === 'ok' ? ledger.value.map((entry) => entry.phase) : []).toStrictEqual([
      'intent',
    ]);
  });

  it('[EFCD-07] a lost answer of a conversion that landed is read back as done with one write (exceptional)', async () => {
    const bench = seedBench(seedOf());
    bench.tracker.failNext('convertToDraft', 'ambiguous-write', { applied: true });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(converts(bench)).toBe(1);
  });
});
