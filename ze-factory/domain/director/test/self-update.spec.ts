import { describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { GitError, serialLock, startedHold } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import {
  sampleConfig,
  sampleFlags,
  samplePlan,
  sampleKnowledge,
  sampleState,
} from '@better-effect/zf-testkit';
import type { BaseStand } from '@better-effect/zf-worktrees';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { selfUpdateSignal } from '../src/self-update.ts';
import { exitCodeOf } from '../src/stop-policy.ts';
import { watchedPaths } from '../src/watched-paths.ts';
import { stepsOf } from '../src/wiring.ts';
import { drive, TEXTS } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import { testDeps, testHeavy } from './support/context.ts';
import type { TestDeps } from './support/context.ts';

const SHA = 'a'.repeat(40);
const PENDING: BaseStand = {
  mainSha: SHA,
  dirty: [],
  newerSelf: true,
  behind: true,
  pendingSelf: true,
  changed: ['ze-factory/apps/cli/src/main.ts', 'pnpm-lock.yaml'],
};
const QUIET: BaseStand = { mainSha: SHA, dirty: [], newerSelf: false, behind: false };

function rig(stand: BaseStand, pinned = false): TestDeps {
  const plan = samplePlan({ flags: sampleFlags(pinned ? { pinnedBase: true } : {}) });
  const parts: TestDeps = testDeps({
    steps: {
      ...quietSteps(),
      standOnBase: () => done(stand),
      selfUpdateDue: () => done(selfUpdateSignal(plan, parts.cell.get())),
    },
    texts: TEXTS,
    plan,
  });
  return parts;
}

function selfHold(parts: TestDeps) {
  return holdsOf(parts.cell.get()).find((record) => record.cause === 'self-update');
}

function wiringOf(parts: TestDeps): WiringContext {
  return {
    plan: parts.plan,
    deps: parts.deps,
    core: parts.core,
    tracker: parts.tracker,
    git: parts.git,
    cell: parts.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(parts),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

async function dueOf(parts: TestDeps) {
  const answer = await run(stepsOf(wiringOf(parts)).selfUpdateDue({ now: 1_000 }), {}, {});
  return answer.kind === 'ok' ? answer.value : undefined;
}

function withHold(state: DirectorState): DirectorState {
  const holds = startedHold(holdsOf(state), {
    scope: 'runner',
    cause: 'self-update',
    evidence: 'x',
    now: 1,
    policy: { baseMs: 1000, maxMs: 60_000 },
  });
  return { ...state, holds };
}

describe('self update: unit tests generated from this BDD description: Given a loop in a run without --base-ref and a base step that reports a newer agent-director or newer process files on main, When the loop ticks, Then the runner hold self-update starts with the changed paths, the loop drains with the reason self-update that ends with code 75, a change outside the watched paths or a dirty clone or a pinned run does nothing, and a base step that fails starts no hold (ADSU-08)', () => {
  it('[ADSU-01] a change under ze-factory holds, says self-update-drain once with the paths, and drains with the reason self-update (valid)', async () => {
    const parts = rig(PENDING);
    const driven = drive(parts);
    const ended = await driven.until(() => driven.end() !== undefined, 20);
    expect(ended).toBe(true);
    expect(driven.end()?.reason).toBe('self-update');
    expect(selfHold(parts)?.scope).toBe('runner');
    expect(selfHold(parts)?.evidence).toContain('ze-factory/apps/cli/src/main.ts');
    const drains = parts.log.events.filter((event) => event.event === 'self-update-drain');
    expect(drains).toHaveLength(1);
    expect(drains[0]?.detail).toStrictEqual({ paths: PENDING.changed });
  });

  it('[ADSU-02] the watched paths are the self paths, the limits, the markers, the tables, the routes, the models, the repository file, the inputs, the round number and the lockfile (valid)', () => {
    const config = sampleConfig();
    const watched = watchedPaths(config);
    for (const path of [
      ...config.selfPaths,
      config.limitsFile,
      config.markersFile,
      ...config.transitionFiles,
      ...config.routeFiles,
      config.modelsFile,
      config.repositoryFile,
      config.inputsBeforeExecutionFile,
      config.roundNumberFile,
      'pnpm-lock.yaml',
    ]) {
      expect(watched).toContain(path);
    }
    expect(exitCodeOf('self-update')).toBe(75);
  });

  it('[ADSU-03] a base step with no newer self starts no hold and no drain (invalid)', async () => {
    const parts = rig(QUIET);
    const driven = drive(parts);
    await driven.until(() => false, 20);
    expect(selfHold(parts)).toBeUndefined();
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADSU-04] a run pinned with --base-ref never self-updates even when the base has newer self paths (invalid)', async () => {
    const parts = rig(PENDING, true);
    const driven = drive(parts);
    await driven.until(() => false, 20);
    expect(selfHold(parts)).toBeUndefined();
    expect(driven.end()).toBeUndefined();
    expect(await dueOf(parts)).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADSU-05] selfUpdateDue gives a drain with the reason self-update and no person while the record lives, and nothing without it (valid)', async () => {
    expect(await dueOf(rig(QUIET))).toBeUndefined();
    const held = testDeps({ state: withHold(sampleState()) });
    expect(await dueOf(held)).toStrictEqual({
      kind: 'drain',
      by: undefined,
      reason: 'self-update',
      why: 'a newer agent-director or newer process files on main',
    });
  });

  it('[ADSU-06] a base step that fails starts no hold and the loop goes on (exceptional)', async () => {
    const parts = testDeps({
      steps: {
        ...quietSteps(),
        standOnBase: () => async () =>
          Promise.resolve(err(new GitError({ message: 'git is gone', args: [], stderr: '' }))),
      },
      texts: TEXTS,
    });
    const driven = drive(parts);
    await driven.until(() => false, 10);
    expect(selfHold(parts)).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
    expect(driven.end()?.reason).not.toBe('self-update');
  });

  it('[ADSU-07] a dirty clone with newer self paths starts no hold, so a restart cannot loop on a clone that cannot move (exceptional)', async () => {
    const parts = rig({ ...PENDING, dirty: ['M ze-factory/x.ts'], pendingSelf: false });
    const driven = drive(parts);
    await driven.until(() => false, 20);
    expect(selfHold(parts)).toBeUndefined();
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });
});
