import { describe, expect, it } from '@rstest/core';
import { DEFAULT_FROZEN_PATHS, serialLock } from '@better-effect/zf-model';
import type { CommitAllowEntry } from '@better-effect/zf-model';
import { sampleKnowledge } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import { sessionDepsOf } from '../src/wiring-deps.ts';
import { finishDepsOf } from '../src/wiring-finish.ts';
import { orderConfigOf } from '../src/wiring-order-tuning.ts';
import { testDeps, testHeavy } from './support/context.ts';

describe('order config of the wiring: unit tests generated from this BDD description: Given the plan of a start with its config, When the wiring builds the prepare context and the request context of an order, Then both get the room prepare stages, the frozen path patterns, the plan-base command and the order speed of the config, an absent order speed is left out, the session check reaches the order only with its switch on, the top models reach it only when the vendor policy holds them, the allowed files reach the order and the finish as the config lists them, the file of the public entries reaches the order only when the config names it, and the switches of the proof patch, the vocabulary, the same files and the threads of a merge and the run targets reach it only when the config sets them', () => {
  it('[ADOC-01] the frozen path patterns and the room prepare stages come from the config as written (valid)', () => {
    const { plan } = testDeps();
    const config = { ...plan.config, frozenPaths: ['^only/'], roomPrepareStages: [] };
    const got = orderConfigOf({ plan: { ...plan, config } });
    expect(got.frozenPaths).toStrictEqual(['^only/']);
    expect(got.roomPrepareStages).toStrictEqual([]);
    expect(got.planBase).toStrictEqual(plan.config.planBase);
  });

  it('[ADOC-02] the default config gives the default frozen path patterns (valid)', () => {
    const { plan } = testDeps();
    expect(orderConfigOf({ plan }).frozenPaths).toStrictEqual(DEFAULT_FROZEN_PATHS);
  });

  it('[ADOC-03] a config with no order speed leaves the key out, and one with it keeps it (exceptional, invalid)', () => {
    const { plan } = testDeps();
    const bare = { ...plan.config };
    delete bare.orderSpeed;
    expect('orderSpeed' in orderConfigOf({ plan: { ...plan, config: bare } })).toBe(false);
    const speed = { nextQuestionCacheMs: 0, upfrontScratch: false };
    const fast = { ...plan.config, orderSpeed: speed };
    expect(orderConfigOf({ plan: { ...plan, config: fast } }).orderSpeed).toStrictEqual(speed);
  });

  it('[ADOC-04] the session check is named only when its switch is on (valid, invalid)', () => {
    const { plan } = testDeps();
    const got = (enabled: boolean): object =>
      orderConfigOf({
        plan: {
          ...plan,
          config: { ...plan.config, sessionChecks: { enabled, width: 2, command: ['node'] } },
        },
      });
    expect(got(true)).toHaveProperty('sessionCheckCommand', ['node']);
    expect(got(false)).not.toHaveProperty('sessionCheckCommand');
    expect(orderConfigOf({ plan })).not.toHaveProperty('sessionCheckCommand');
  });

  it('[ADOC-05] the top models of the vendor policy reach the order, and a policy with none leaves the key out (valid, invalid)', () => {
    const { plan } = testDeps();
    const vendorPolicy = { ...plan.vendorPolicy, topModels: ['opus'] };
    expect(orderConfigOf({ plan: { ...plan, vendorPolicy } }).topModels).toStrictEqual(['opus']);
    expect(orderConfigOf({ plan })).not.toHaveProperty('topModels');
  });

  it('[ADOC-06] the allowed files of the config reach the order and the finish, and a config with none leaves the key out of both (valid, invalid)', () => {
    const base = testDeps();
    const wired = (config: typeof base.plan.config): readonly object[] => {
      const { core, tracker, git, cell, deps } = base;
      const c = {
        core,
        tracker,
        git,
        cell,
        deps,
        plan: { ...base.plan, config },
        knowledge: sampleKnowledge(),
        lock: serialLock(),
        heavy: testHeavy(base),
        memory: newMemory(),
        commonDir: '/clone/.git',
      };
      const session = sessionDepsOf(c, new Set<string>());
      return [orderConfigOf(c), finishDepsOf(c, { commonDir: c.commonDir, session })];
    };
    const commitAllow: readonly CommitAllowEntry[] = [
      { issue: 384, path: '.github/workflows/ci.yml', addsOnly: ['x'] },
    ];
    for (const got of wired({ ...base.plan.config, commitAllow })) {
      expect(got).toHaveProperty('commitAllow', commitAllow);
    }
    for (const got of wired(base.plan.config)) expect(got).not.toHaveProperty('commitAllow');
  });

  it('[ADOC-07] the file of the public entries reaches the order, and a config without it leaves the key out (valid, exceptional)', () => {
    const { plan } = testDeps();
    const bare = { ...plan.config };
    delete bare.publicEntries;
    expect(orderConfigOf({ plan: { ...plan, config: bare } })).not.toHaveProperty('publicEntries');
    const named = { ...plan.config, publicEntries: 'a/list.ts' };
    expect(orderConfigOf({ plan: { ...plan, config: named } }).publicEntries).toBe('a/list.ts');
  });

  it('[ADOC-08] the switches of the proof patch, the vocabulary, the same files and the threads of a merge and the run targets reach the order, and a switch that is off or absent leaves its key out (valid, invalid, exceptional)', () => {
    const { plan } = testDeps();
    const got = (patch: Partial<typeof plan.config>) =>
      orderConfigOf({ plan: { ...plan, config: { ...plan.config, ...patch } } });
    const on = {
      publishPlanProof: true,
      planVocabulary: true,
      samePlanFiles: true,
      mergeNeedsThreads: true,
    };
    const runTargets = ['test', 'jscpd'];
    expect(got({ ...on, runTargets })).toMatchObject({ ...on, runTargets });
    const off = {
      publishPlanProof: false,
      planVocabulary: false,
      samePlanFiles: false,
      mergeNeedsThreads: false,
    };
    for (const order of [got({}), got(off)]) {
      for (const key of [...Object.keys(on), 'runTargets']) expect(order).not.toHaveProperty(key);
    }
  });
});
