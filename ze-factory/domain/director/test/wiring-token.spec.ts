import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError, serialLock } from '@better-effect/zf-model';
import { sampleConfig, sampleKnowledge, sampleState } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { sessionDepsOf } from '../src/wiring-deps.ts';
import { finishDepsOf } from '../src/wiring-finish.ts';
import { testDeps, testHeavy } from './support/context.ts';

const COMMON_DIR = '/clone/.git';

function contextOf(token: () => Op<string, TrackerError>): WiringContext {
  const base = testDeps({ state: sampleState() });
  return {
    plan: base.plan,
    deps: { ...base.deps, token },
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
}

describe('wiring-token: unit tests generated from this BDD description: Given a wiring context whose token port comes from the caller, When the finish deps are built, Then the token of the finish deps is the token port of the caller, a failure of the port reaches the finish deps unchanged, an empty token is passed on as it is, and the proof switch, the RED trial, the mode of the plan runs and the verdict form come from the config or are off', () => {
  it('[ADWK-01] the finish deps read the token through the port of the caller (valid)', async () => {
    let reads = 0;
    const c = contextOf(() => {
      reads += 1;
      return async () => Promise.resolve(ok('from-port'));
    });
    expect(
      await run(
        finishDepsOf(c, {
          commonDir: COMMON_DIR,
          session: sessionDepsOf(c, new Set<string>()),
        }).token(),
      ),
    ).toStrictEqual(ok('from-port'));
    expect(reads).toBe(1);
  });

  it('[ADWK-02] a failure of the port reaches the finish deps with the same tracker error (invalid)', async () => {
    const failure = new TrackerError({
      message: 'no GitHub token: nothing',
      class: 'credentials-lost',
      status: undefined,
      write: false,
    });
    const c = contextOf(() => async () => Promise.resolve(err(failure)));
    expect(
      await run(
        finishDepsOf(c, {
          commonDir: COMMON_DIR,
          session: sessionDepsOf(c, new Set<string>()),
        }).token(),
      ),
    ).toStrictEqual(err(failure));
  });

  it('[ADWK-03] an empty token of the port is passed on without a check or a fallback (exceptional)', async () => {
    const c = contextOf(() => async () => Promise.resolve(ok('')));
    expect(
      await run(
        finishDepsOf(c, {
          commonDir: COMMON_DIR,
          session: sessionDepsOf(c, new Set<string>()),
        }).token(),
      ),
    ).toStrictEqual(ok(''));
  });

  it('[ADWK-04] the finish deps give the window of the limits and report a cut by the cap bound only for a now signal with the reason cap (valid, invalid)', () => {
    const c = contextOf(() => async () => Promise.resolve(ok('tok')));
    const deps = finishDepsOf(c, {
      commonDir: COMMON_DIR,
      session: sessionDepsOf(c, new Set<string>()),
    });
    expect(deps.failureWindowMs).toBe(c.knowledge.limits.itemFailureWindow);
    expect(deps.capCut()).toBe(false);
    c.memory.signal = { kind: 'drain', by: 'cap', reason: 'cap', why: 'max items' };
    expect(deps.capCut()).toBe(false);
    c.memory.signal = { kind: 'now', by: 'sigint', reason: 'now', why: 'a second signal' };
    expect(deps.capCut()).toBe(false);
    c.memory.signal = {
      kind: 'now',
      by: 'cap',
      reason: 'cap',
      why: 'the drain after the cap took longer than 60 minutes',
    };
    expect(deps.capCut()).toBe(true);
    expect(deps.stopCause?.()).toBe('cap-drain-timeout');
    c.memory.signal = { kind: 'now', by: undefined, reason: 'self-update', why: 'late' };
    expect(deps.capCut()).toBe(false);
    expect(deps.stopCause?.()).toBe('self-update-drain-timeout');
  });

  it('[ADWK-10] the finish deps carry the preflight and plan-base commands and the frozen patterns of the config (valid)', () => {
    const base = testDeps({ state: sampleState() });
    const config = sampleConfig({
      preflight: ['pnpm', 'run', 'preflight'],
      planBase: ['node', 'plan-base.ts', '--file'],
      frozenPaths: ['\\.snap$', '^spec/'],
      gateJudge: { exact: true },
      redCaseJudge: { sharedIds: ['^shared/'] },
      closedFolders: 'config/closed.json',
    });
    const c: WiringContext = {
      ...contextOf(() => async () => Promise.resolve(ok('tok'))),
      plan: { ...base.plan, config },
    };
    const deps = finishDepsOf(c, {
      commonDir: COMMON_DIR,
      session: sessionDepsOf(c, new Set<string>()),
    });
    expect(deps.commands.preflight).toStrictEqual(['pnpm', 'run', 'preflight']);
    expect(deps.commands.planBase).toStrictEqual(['node', 'plan-base.ts', '--file']);
    expect(deps.commands.frozenPaths).toStrictEqual(['\\.snap$', '^spec/']);
    expect(deps.commands.exactJudge).toBe(true);
    expect(deps.commands.redCaseJudge).toStrictEqual({ sharedIds: ['^shared/'] });
    expect(deps.commands.closedFolders).toBe('config/closed.json');
    expect(deps.commands.redScope).toStrictEqual(config.redScope);
    expect(deps.commands.cleanRoom).toStrictEqual(config.cleanRoom);
  });

  it('[ADWK-11] the finish deps carry the proof switch, the RED trial, the mode of the plan runs and the verdict form, and a config without them gives off (valid, exceptional)', () => {
    const base = testDeps({ state: sampleState() });
    const depsOf = (config: ReturnType<typeof sampleConfig>) => {
      const c: WiringContext = {
        ...contextOf(() => async () => Promise.resolve(ok('tok'))),
        plan: { ...base.plan, config },
      };
      return finishDepsOf(c, {
        commonDir: COMMON_DIR,
        session: sessionDepsOf(c, new Set<string>()),
      });
    };
    const on = depsOf(
      sampleConfig({
        publishPlanProof: true,
        redGreenTrial: true,
        planRunOnRecord: 'note',
        verdictForm: true,
      }),
    );
    expect(on.commands).toMatchObject({
      publishPlanProof: true,
      redGreenTrial: true,
      planRunOnRecord: 'note',
    });
    expect(on.verdictForm).toBe(true);
    const bare = depsOf(sampleConfig());
    expect(bare.commands).toMatchObject({
      publishPlanProof: false,
      redGreenTrial: false,
      planRunOnRecord: 'off',
    });
    expect(bare.verdictForm).toBe(false);
  });
});
