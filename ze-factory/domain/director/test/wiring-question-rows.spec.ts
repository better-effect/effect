import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_SLOT, sampleKnowledge } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import type { PrepareContext } from '@better-effect/zf-work-order';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { prepareContextOf, requestContextOf } from '../src/wiring-deps.ts';
import { testDeps, testHeavy } from './support/context.ts';
import type { TestDeps } from './support/context.ts';

const OTHER_SLOT = 'mbp-worker-2';
const OTHER_ISSUE = 77;

function loopOver(base: TestDeps): WiringContext {
  return {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

function orderOf(c: WiringContext, slot = SAMPLE_SLOT, issue = SAMPLE_ISSUE): PrepareContext {
  return prepareContextOf(c, {
    claimed: sampleClaimed({ slot, issue }),
    base: { mainSha: 'abc', dirty: [], newerSelf: false },
    signal: { aborted: false },
  });
}

describe('the question rows of a loop', () => {
  it('[WQR-01] every order and every request of one loop get the same rows (valid)', () => {
    const c = loopOver(testDeps());
    const rows = orderOf(c).questionRows;
    expect(rows).toBeDefined();
    expect(orderOf(c, OTHER_SLOT, OTHER_ISSUE).questionRows).toBe(rows);
    expect(requestContextOf(c, SAMPLE_SLOT, { aborted: false }).questionRows).toBe(rows);
    expect(requestContextOf(c, OTHER_SLOT, { aborted: false }).questionRows).toBe(rows);
  });

  it('[WQR-02] two loops over the same tracker get rows of their own (invalid)', () => {
    const base = testDeps();
    const one = orderOf(loopOver(base));
    const two = orderOf(loopOver(base));
    expect(one.tracker).toBe(two.tracker);
    expect(one.questionRows).toBeDefined();
    expect(two.questionRows).toBeDefined();
    expect(one.questionRows).not.toBe(two.questionRows);
  });
});
