import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { SAMPLE_MAIN_CLONE, sampleConfig, sampleKnowledge } from '@better-effect/zf-testkit';
import { candidatePortsOf } from '../src/wiring-deps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { testDeps, testHeavy } from './support/context.ts';

const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;

function noDecisionOf(config: ReturnType<typeof sampleConfig>): readonly string[] | undefined {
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
  return candidatePortsOf(c).noDecision;
}

describe('wiring no decision: unit tests generated from this BDD description: Given a director config with decide.excludedModels, When the director builds the candidate ports, Then the ports carry the excluded models, an empty list for the default, and the list in its order (ADWN-01 to ADWN-03)', () => {
  it('[ADWN-01] the default config gives an empty list (valid)', () => {
    expect(noDecisionOf(sampleConfig())).toStrictEqual([]);
  });

  it('[ADWN-02] a config with a model gives that list (valid)', () => {
    expect(
      noDecisionOf(
        sampleConfig({
          decide: { excludedModels: ['claude-haiku-5-5'], questionsToQuorum: false },
        }),
      ),
    ).toStrictEqual(['claude-haiku-5-5']);
  });

  it('[ADWN-03] a config with several models keeps their order (exceptional)', () => {
    expect(
      noDecisionOf(
        sampleConfig({
          decide: { excludedModels: ['b-1', 'a-1', 'c-1'], questionsToQuorum: false },
        }),
      ),
    ).toStrictEqual(['b-1', 'a-1', 'c-1']);
  });
});
