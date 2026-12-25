import { describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { GitError, serialLock, startedHold } from '@better-effect/zf-model';
import type { DirectorConfig, DirectorState } from '@better-effect/zf-model';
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
import { ignoredChange, watchedPaths } from '../src/watched-paths.ts';
import { stepsOf } from '../src/wiring.ts';
import { drive, TEXTS } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import { testDeps, testHeavy } from './support/context.ts';
import type { TestDeps } from './support/context.ts';

const SHA = 'a'.repeat(40);
const DRAINS: DirectorConfig = {
  ...sampleConfig(),
  base: { ...sampleConfig().base, selfUpdateStop: 'drain' },
};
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
  const plan = samplePlan({
    config: DRAINS,
    flags: sampleFlags(pinned ? { pinnedBase: true } : {}),
  });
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

describe('self update: unit tests generated from this BDD description: Given a loop in a run without --base-ref, the setting base.selfUpdateStop on drain and a base step that reports a newer agent-director or newer process files on main, When the loop ticks, Then the runner hold self-update starts with the changed paths, the loop drains with the reason self-update that ends with code 75, a change outside the watched paths or a dirty clone or a pinned run does nothing, and a base step that fails starts no hold (ADSU-08)', () => {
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

  it('[ADSU-02] the watched paths are the self paths, the limits, the markers, the tables, the routes, the models, the repository file, the inputs, the round number and no lockfile (valid)', () => {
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
    ]) {
      expect(watched).toContain(path);
    }
    expect(watched).not.toContain('pnpm-lock.yaml');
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
    const held = testDeps({ state: withHold(sampleState()), plan: { config: DRAINS } });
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

  it('[ADSU-21] a change to a doc, a spec, a test folder or a markdown file under a self path is ignored, and a source file, a package file or a process file is not (valid, invalid)', () => {
    const config = { ...sampleConfig(), selfPaths: ['ze-factory'] };
    for (const path of [
      'ze-factory/docs/runner/claims.md',
      'ze-factory/domain/director/test/loop.spec.ts',
      'ze-factory/domain/director/test/support/drive.ts',
      'ze-factory/domain/director/src/loop.spec.ts',
      'ze-factory/domain/director/README.md',
    ]) {
      expect(ignoredChange(config, path)).toBe(true);
    }
    for (const path of [
      'ze-factory/domain/director/src/loop.ts',
      'ze-factory/domain/director/package.json',
      'ze-factory/config/ze-factory.json',
      config.limitsFile,
      ...config.routeFiles,
    ]) {
      expect(ignoredChange(config, path)).toBe(false);
    }
  });

  it('[ADSU-22] a markdown file outside the self paths and a path that is no self path are never ignored, also a watched markdown file (exceptional)', () => {
    const config = {
      ...sampleConfig(),
      selfPaths: ['ze-factory'],
      limitsFile: 'ze-factory/docs/limits.md',
    };
    expect(ignoredChange(config, 'ai-sdlc/common-knowledge/limits.md')).toBe(false);
    expect(ignoredChange(config, 'other/test/a.spec.ts')).toBe(false);
    expect(ignoredChange(config, 'ze-factory/docs/limits.md')).toBe(false);
    expect(ignoredChange(config, 'ze-factory/docs/other.md')).toBe(true);
    expect(ignoredChange({ ...config, selfPaths: [] }, 'ze-factory/docs/other.md')).toBe(false);
  });

  it('[ADSU-23] a lockfile change alone is no self update (invalid)', () => {
    const config = { ...sampleConfig(), selfPaths: ['ze-factory'] };
    expect(
      watchedPaths(config).some((path) => path.endsWith('.yaml') && path.includes('lock')),
    ).toBe(false);
    expect(ignoredChange(config, 'pnpm-lock.yaml')).toBe(false);
  });

  it('[ADSU-24] the stand step of the wiring drops docs, specs and the lockfile from the newer self paths and keeps a source file (valid, invalid)', async () => {
    const base = { head: SHA, remote: { 'origin/main': 'b'.repeat(40) } };
    const docs = testDeps({
      texts: TEXTS,
      git: { ...base, changed: ['agent-director/README.md', 'agent-director/x/test/a.spec.ts'] },
    });
    const quiet = await run(stepsOf(wiringOf(docs)).standOnBase({ startSha: SHA }), {}, {});
    expect(quiet.kind === 'ok' && quiet.value.newerSelf).toBe(false);
    const code = testDeps({
      texts: TEXTS,
      git: { ...base, changed: ['agent-director/README.md', 'agent-director/x/src/a.ts'] },
    });
    const loud = await run(stepsOf(wiringOf(code)).standOnBase({ startSha: SHA }), {}, {});
    expect(loud.kind === 'ok' && loud.value.changed).toStrictEqual(['agent-director/x/src/a.ts']);
  });
});
