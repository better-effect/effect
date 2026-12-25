import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import { sampleKnowledge, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { continueOf } from '../src/wiring-continue.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { testDeps, testHeavy } from './support/context.ts';

function contextOf(slots: ReturnType<typeof sampleSlot>[]): WiringContext {
  const base = testDeps({ state: sampleState({ slots }) });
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

const REFUSED_NO_RUN = { kind: 'refused', why: 'no run', held: 'paused-run', side: 'director' };

describe('wiring of the continuation of a paused run: unit tests generated from this BDD description: Given a slot, When the finish asks to continue its paused run, Then a slot with no run, a slot that is not in the state and a slot that holds a job all give the refusal no run with held paused-run and side director, and the ask never fails', () => {
  it('[CWI-01] a slot with no run gives the refusal no run (invalid)', async () => {
    const c = contextOf([sampleSlot({ run: null, phase: 'free' })]);
    const result = await run(continueOf(c)(sampleSlot().slot));
    expect(result).toStrictEqual({ kind: 'ok', value: REFUSED_NO_RUN });
  });

  it('[CWI-02] a slot that is not in the state gives the same refusal (exceptional)', async () => {
    const c = contextOf([sampleSlot()]);
    const result = await run(continueOf(c)('no-such-slot'));
    expect(result).toStrictEqual({ kind: 'ok', value: REFUSED_NO_RUN });
  });

  it('[CWI-03] a slot that holds a job run gives the same refusal (exceptional)', async () => {
    const job = sampleSlot({ run: { ...sampleRun(), state: 'job' } });
    const result = await run(continueOf(contextOf([job]))(job.slot));
    expect(result).toStrictEqual({ kind: 'ok', value: REFUSED_NO_RUN });
  });
});
