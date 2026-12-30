import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import { sampleConfig, sampleKnowledge } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { runFilesFor, sessionDepsOf } from '../src/wiring-deps.ts';
import { finishDepsOf } from '../src/wiring-finish.ts';
import { orderConfigOf } from '../src/wiring-order-tuning.ts';
import { testDeps, testHeavy } from './support/context.ts';

const FAULTS = { retryWaitsSeconds: [], requeues: 0, requeueSeconds: 60 };

function contextOf(patch: Partial<DirectorConfig> = {}): WiringContext {
  const base = testDeps();
  return {
    plan: { ...base.plan, config: { ...sampleConfig(), ...patch } },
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

function finishOf(c: WiringContext) {
  return finishDepsOf(c, { commonDir: c.commonDir, session: sessionDepsOf(c, new Set<string>()) });
}

describe('wiring of the merge inside the run and of the asker check: unit tests generated from this BDD description: Given the config of the runner, When the order and the finish are wired, Then faults.mergeMainInRun reaches both and is off with no key (WMR-01, WMR-02), decide.checkAsker reaches the finish and is off with no key (WMR-03), and the prepare after a merge reads the steps of the tree (WMR-04)', () => {
  it('[WMR-01] the switch reaches the order and the finish (valid)', () => {
    const c = contextOf({ faults: { ...FAULTS, mergeMainInRun: true } });
    expect(orderConfigOf(c).mergeInRun).toBe(true);
    expect(finishOf(c).faults?.mergeMainInRun).toBe(true);
  });

  it('[WMR-02] with no key, or off, the order says that the next run merges (invalid)', () => {
    expect(orderConfigOf(contextOf())).not.toHaveProperty('mergeInRun');
    const off = contextOf({ faults: { ...FAULTS, mergeMainInRun: false } });
    expect(orderConfigOf(off)).not.toHaveProperty('mergeInRun');
  });

  it('[WMR-03] the asker check follows its key (valid, invalid)', () => {
    const decide = { excludedModels: [], questionsToQuorum: false };
    expect(finishOf(contextOf({ decide: { ...decide, checkAsker: true } })).checkAsker).toBe(true);
    expect(finishOf(contextOf({ decide })).checkAsker).toBe(false);
  });

  it('[WMR-04] the prepare of a tree with no step runs nothing, also for a slot with no run (exceptional)', async () => {
    const c = contextOf();
    await run(runFilesFor(c).writeText('/tree-steps.json', '[]\n'));
    const prepare = finishOf(c).mergedTree;
    if (prepare === undefined) return panic('the finish has no prepare');
    const ended = await run(prepare({ slot: 'nobody', path: '/wt', head: 'd'.repeat(40) }));
    expect(ended).toStrictEqual({ kind: 'ok', value: undefined });
    return undefined;
  });
});
