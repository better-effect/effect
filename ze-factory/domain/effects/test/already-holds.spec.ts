import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { samplePull } from '@better-effect/zf-testkit';

const PR = 7;
const READY: ResultEffect = { kind: 'mark-pr-ready' };
const UPDATE: ResultEffect = { kind: 'update-branch' };

function count(bench: ReturnType<typeof seedBench>, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

function benchOf(effect: ResultEffect, patch: Parameters<typeof samplePull>[1] = {}) {
  return seedBench({
    state: 'green',
    pulls: [samplePull(PR, patch)],
    effects: [effect],
    run: { pull: PR },
  });
}

describe('effects whose target state already holds: unit tests generated from this BDD description: Given a result whose effect wants a state that the PR already has, When the effect is mark-pr-ready on a ready PR or update-branch on a branch that is not behind, Then the effect is done with no write and no new model round (AHD-01, AHD-02, AHD-03); When the PR is a draft or the branch is behind, Then the write is made once (AHD-04, AHD-05); When the item has no PR or the merge state is dirty or unknown, Then the effect is still refused (AHD-06, AHD-07)', () => {
  it('[AHD-01] mark-pr-ready on a PR that is not a draft is done with no write (valid)', async () => {
    const bench = benchOf(READY, { draft: false });
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(count(bench, 'markReady')).toBe(0);
  });

  it('[AHD-02] update-branch on a clean branch is done with no write (valid)', async () => {
    const bench = benchOf(UPDATE, { mergeState: 'clean' });
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(count(bench, 'updateBranch')).toBe(0);
  });

  it('[AHD-03] update-branch on an unstable or has-hooks branch is done with no write, in any letter case (valid)', async () => {
    for (const mergeState of ['unstable', 'HAS_HOOKS']) {
      const bench = benchOf(UPDATE, { mergeState });
      expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
      expect(count(bench, 'updateBranch')).toBe(0);
    }
  });

  it('[AHD-04] mark-pr-ready on a draft PR marks it once (valid)', async () => {
    const bench = benchOf(READY, { draft: true });
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(count(bench, 'markReady')).toBe(1);
    expect(bench.tracker.pullOf(PR)?.draft).toBe(false);
  });

  it('[AHD-05] update-branch on a branch that is behind updates it once (valid)', async () => {
    const bench = benchOf(UPDATE, { mergeState: 'behind' });
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(count(bench, 'updateBranch')).toBe(1);
  });

  it('[AHD-06] an item with no PR is still refused for both effects (invalid)', async () => {
    for (const effect of [READY, UPDATE]) {
      const bench = seedBench({ state: 'green', pulls: [], effects: [effect] });
      expect(await runBench(bench)).toStrictEqual({
        kind: 'refused',
        index: 0,
        why: 'the item has no pull request',
      });
    }
  });

  it('[AHD-07] update-branch on a dirty or unknown merge state is still refused and writes nothing (exceptional)', async () => {
    for (const mergeState of ['dirty', 'unknown']) {
      const bench = benchOf(UPDATE, { mergeState });
      expect(await runBench(bench)).toStrictEqual({
        kind: 'refused',
        index: 0,
        why: 'the branch is not behind main',
      });
      expect(count(bench, 'updateBranch')).toBe(0);
    }
  });
});
