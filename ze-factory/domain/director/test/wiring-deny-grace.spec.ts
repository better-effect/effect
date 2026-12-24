import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { SAMPLE_MAIN_CLONE, sampleConfig, sampleKnowledge } from '@better-effect/zf-testkit';
import { launchDepsOf, sessionDepsOf } from '../src/wiring-deps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { testDeps, testHeavy } from './support/context.ts';

const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;

function graceOf(config: ReturnType<typeof sampleConfig>): number | undefined {
  const base = testDeps({ git: { commonDir: COMMON_DIR }, plan: { config } });
  const c: WiringContext = {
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
    commonDir: COMMON_DIR,
  };
  return launchDepsOf(c, sessionDepsOf(c, new Set<string>())).denyGraceMs;
}

describe('wiring deny grace: unit tests generated from this BDD description: Given a director config with permissionPrompts.graceSeconds, When the director builds the launch dependencies, Then the grace in milliseconds is the seconds of the config times 1000, 0 for the default, and the largest value of the config for the bound (ADGR-01 to ADGR-03)', () => {
  it('[ADGR-01] the default config gives a grace of 0 milliseconds (valid)', () => {
    expect(graceOf(sampleConfig())).toBe(0);
  });

  it('[ADGR-02] a grace of 45 seconds gives 45000 milliseconds (valid)', () => {
    expect(graceOf(sampleConfig({ permissionPrompts: { graceSeconds: 45 } }))).toBe(45_000);
  });

  it('[ADGR-03] the bound of 3600 seconds gives 3600000 milliseconds (exceptional)', () => {
    expect(graceOf(sampleConfig({ permissionPrompts: { graceSeconds: 3600 } }))).toBe(3_600_000);
  });
});
