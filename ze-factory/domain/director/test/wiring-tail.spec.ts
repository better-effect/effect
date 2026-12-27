import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { sampleConfig, sampleKnowledge } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { sessionDepsOf } from '../src/wiring-deps.ts';
import { finishDepsOf } from '../src/wiring-finish.ts';
import { recoverTailsOf } from '../src/wiring-tail.ts';
import { testDeps, testHeavy } from './support/context.ts';

function contextOf(detach: boolean | undefined): WiringContext {
  const base = testDeps();
  const config =
    detach === undefined ? sampleConfig() : { ...sampleConfig(), finishTail: { detach } };
  return {
    plan: { ...base.plan, config },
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

function depsOf(c: WiringContext) {
  return finishDepsOf(c, { commonDir: c.commonDir, session: sessionDepsOf(c, new Set<string>()) });
}

const IDLE: Op<void, StateError> = async () => Promise.resolve({ kind: 'ok', value: undefined });

describe('wiring of the finish tail: unit tests generated from this BDD description: Given the config of the runner, When the wiring builds the finish deps, Then the switch finishTail.detach reaches the finish, and a missing key keeps the tail inside the slot (FTLW-01, FTLW-02); When a later task is started twice with one key, Then only the first starts (FTLW-03); When the recovery step is built, Then it scans the scratch folders under the common folder (FTLW-04)', () => {
  it('[FTLW-01] the repository switch on reaches the finish deps (valid)', () => {
    expect(depsOf(contextOf(true)).detachTail).toBe(true);
  });

  it('[FTLW-02] a config with no finishTail key, or the switch off, keeps the present order (invalid)', () => {
    expect(depsOf(contextOf(undefined)).detachTail).toBe(false);
    expect(depsOf(contextOf(false)).detachTail).toBe(false);
  });

  it('[FTLW-03] a second later task with the same key starts nothing while the first runs (exceptional)', () => {
    const c = contextOf(true);
    const keys: string[] = [];
    c.memory.start = (key) => {
      keys.push(key);
      c.memory.tasks.set(key, {
        done: Promise.withResolvers<never>().promise,
        abort: () => undefined,
      });
    };
    const d = depsOf(c);
    d.later('tail:r1', IDLE);
    d.later('tail:r1', IDLE);
    d.later('tail:r2', IDLE);
    expect(keys).toStrictEqual(['tail:r1', 'tail:r2']);
  });

  it('[FTLW-04] the recovery step scans the scratch folders and counts nothing on an empty disk (valid)', async () => {
    const c = contextOf(true);
    const recover = recoverTailsOf(c, depsOf(c));
    const done = await run(recover());
    expect(done).toMatchObject({ kind: 'ok', value: 0 });
  });
});
