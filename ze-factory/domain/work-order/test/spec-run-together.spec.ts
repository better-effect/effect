import { DEFAULT_CLOCK, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { stopper } from '@better-effect/zf-testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { runSpecs } from '../src/spec-run.ts';
import type { SpecContext } from '../src/spec-run.ts';

const TREE = '/main/.worktrees/red-12';
const ROOT = 'packages/cli/test';
const RSTEST = '/main/node_modules/@rstest/core/bin/rstest.js';
const PLACE = { tree: TREE, where: 'the worktree of your order' };
const PLAIN = ['a', 'b', 'c'].map((name) => `${ROOT}/${name}.spec.ts`);
const E2E = ['x', 'y'].map((name) => `${ROOT}/${name}.e2e.spec.ts`);
const HOLD_MS = 5;

function bed(parallelRuns: boolean | undefined, stopAt?: number) {
  const controller = stopper();
  const live = new Set<string>();
  const seen: string[] = [];
  let peak = 0;
  let e2ePeak = 0;
  const context: SpecContext = {
    files: memoryFolder({
      [RSTEST]: 'bin',
      ...Object.fromEntries([...PLAIN, ...E2E].map((spec) => [`${TREE}/${spec}`, 'spec'])),
    }),
    mainClone: '/main',
    nxCacheFolder: '.nx/cache',
    signal: controller.signal,
    ...(parallelRuns === undefined
      ? {}
      : { orderSpeed: { nextQuestionCacheMs: 0, upfrontScratch: true, parallelRuns } }),
    exec: (input) =>
      op('fake-rstest')(async () => {
        const spec = input.args.at(-1) ?? '';
        seen.push(spec);
        live.add(spec);
        peak = Math.max(peak, live.size);
        e2ePeak = Math.max(e2ePeak, spec.includes('.e2e.') ? live.size : 0);
        if (seen.length === stopAt) controller.abort();
        await DEFAULT_CLOCK.sleep(HOLD_MS);
        live.delete(spec);
        return { code: 0, stdout: '', stderr: '' };
      }),
  };
  return { context, seen, peak: () => peak, e2ePeak: () => e2ePeak };
}

describe('the specs of one request: unit tests generated from this BDD description: Given a request that names some spec files, When parallelRuns is on, Then the plain specs run at the same time, the e2e specs run alone after them, the reports keep the order of the request, a stop gives no report and starts no e2e spec, and with the key off or absent each spec runs after the one before it (SPTG-01 to SPTG-04)', () => {
  it('[SPTG-01] three plain specs run at the same time and come back in the order of the request (valid)', async () => {
    const b = bed(true);
    const runs = valueOf(await run(runSpecs(b.context, PLACE, PLAIN)));
    expect(b.peak()).toBe(3);
    expect(runs?.map(({ spec }) => spec)).toStrictEqual(PLAIN);
  });

  it('[SPTG-02] e2e specs run one by one after the plain ones, and the order of the reports stays (valid)', async () => {
    const b = bed(true);
    const asked = [...E2E, ...PLAIN];
    const runs = valueOf(await run(runSpecs(b.context, PLACE, asked)));
    expect(b.e2ePeak()).toBe(1);
    expect(b.seen.slice(-2).every((spec) => spec.includes('.e2e.'))).toBe(true);
    expect(runs?.map(({ spec }) => spec)).toStrictEqual(asked);
  });

  it('[SPTG-03] with the key off or absent one spec runs at a time (invalid)', async () => {
    for (const flag of [false, undefined]) {
      const b = bed(flag);
      const runs = valueOf(await run(runSpecs(b.context, PLACE, PLAIN)));
      expect(b.peak()).toBe(1);
      expect(runs).toHaveLength(3);
    }
  });

  it('[SPTG-04] a stop during the runs gives no report and starts no e2e spec, and no spec gives an empty report (exceptional)', async () => {
    const b = bed(true, 1);
    expect(valueOf(await run(runSpecs(b.context, PLACE, [...PLAIN, ...E2E])))).toBeUndefined();
    expect(b.seen.some((spec) => spec.includes('.e2e.'))).toBe(false);
    expect(valueOf(await run(runSpecs(bed(true).context, PLACE, [])))).toStrictEqual([]);
  });
});
