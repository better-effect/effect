import { describe, expect, it } from '@rstest/core';
import { settleSync } from '@better-effect/kernel';
import { STEPS } from '../agent-director/src/wiring.ts';
import { sampleState } from './support/agent-director/fixtures.ts';

const HOOKS: readonly string[] = [
  'ensureSlots',
  'retryStart',
  'clearSession',
  'postStartLine',
  'postEndLine',
  'sendOrder',
  'sendFollowUp',
  'answerDialog',
  'recoverAll',
  'claimForFreeSlots',
  'startBeat',
  'readTeamStop',
  'stopKind',
  'capsReached',
  'applyStop',
  'checkBreakers',
  'mayLiftHold',
  'drain',
  'stopNow',
  'endAll',
  'prepareOrder',
  'followUpOf',
  'serveRequests',
  'readWatchFacts',
  'observe',
  'stopStuck',
  'usageOf',
  'parseTransitions',
  'finishRun',
  'dueJobs',
  'runJob',
];

describe('index: unit tests generated from this BDD description: Given the package, When the index is loaded, Then no stub runs and STEPS has every hook', () => {
  it('[ADI-01] STEPS has the 31 hooks of the loop and each one is a function', () => {
    expect(Object.keys(STEPS).toSorted()).toStrictEqual([...HOOKS].toSorted());
    expect(Object.values(STEPS).every((hook) => typeof hook === 'function')).toBe(true);
    expect(HOOKS).toHaveLength(31);
  });

  it('[ADI-02] loading the index runs no stub and exports the loop entry', async () => {
    const loaded = await import('../agent-director/src/index.ts');
    expect(typeof loaded.runDirector).toBe('function');
    expect(loaded.STEPS).toBe(STEPS);
    expect(typeof loaded.exitCodeOf).toBe('function');
  });

  it('[ADI-03] calling a hook of STEPS panics with NotImplemented', () => {
    const called = settleSync(() => STEPS.dueJobs({ state: sampleState(), now: 0 }));
    expect(called.kind).toBe('defect');
    if (called.kind === 'defect') {
      expect(Reflect.get(Object(called.defect), 'name')).toBe('NotImplemented');
    }
  });

  it('[ADI-04] STEPS is frozen, so a hook cannot be replaced by accident', () => {
    expect(Object.isFrozen(STEPS)).toBe(true);
  });
});
