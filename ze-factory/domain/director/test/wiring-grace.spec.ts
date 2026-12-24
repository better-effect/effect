import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_SLOT, sampleKnowledge } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { prepareContextOf } from '../src/wiring-deps.ts';
import { testDeps, testHeavy } from './support/context.ts';

function graceOf(limitsText: string): number | undefined {
  const base = testDeps();
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge({ limitsText }),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return prepareContextOf(c, {
    claimed: sampleClaimed({ slot: SAMPLE_SLOT, issue: SAMPLE_ISSUE }),
    base: { mainSha: 'abc', dirty: [], newerSelf: false },
    signal: { aborted: false },
  }).mergedOpenGraceMs;
}

describe('merged-open grace of the prepare context: unit tests generated from this BDD description: Given a limits file, When the prepare context is built, Then it carries the merged-open-grace limit in milliseconds (WGR-01), and a missing or bad line leaves it out so that the route never ends a merged PR with no model (WGR-02, WGR-03)', () => {
  it('[WGR-01] a line of 10 minutes gives 600000 ms (valid)', () => {
    expect(graceOf('- `merged-open-grace`: 10 minutes. The rest of the line.')).toBe(600_000);
  });

  it('[WGR-02] a text with no such line gives nothing (invalid)', () => {
    expect(graceOf('- `wip-plan`: 15.')).toBeUndefined();
  });

  it('[WGR-03] a line with no number of minutes or hours gives nothing (exceptional)', () => {
    expect(graceOf('- `merged-open-grace`: soon.')).toBeUndefined();
  });
});
