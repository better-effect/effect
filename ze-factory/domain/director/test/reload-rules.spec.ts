import { describe, expect, it } from '@rstest/core';
import { sampleConfig, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import {
  CONFIG_PATH,
  detailsOf,
  filesAt,
  hotConfig,
  LIMITS,
  movesOf,
  NEW,
  OLD,
  pendingOn,
  reloadWorld,
  stopped,
} from './support/reload-world.ts';

const CONFIG = sampleConfig();
const CODE = 'ze-factory/domain/director/src/loop.ts';
const TICKS_A_MINUTE = 4;

const RUNNING = sampleState({
  slots: [
    sampleSlot({
      phase: 'running',
      run: sampleRun({
        worktree: {
          path: '/w',
          name: 'issue-7',
          branch: 'issue-7',
          detached: false,
          scratch: false,
          madeByThisRun: true,
        },
      }),
    }),
  ],
});
const FINISHING = sampleState({ slots: [sampleSlot({ phase: 'finishing', run: sampleRun() })] });

describe('reload of the rules: unit tests generated from this BDD description: Given a runner with base.hotReload and a main branch that moved, When only process pages or the config changed, Then the runner checks the new values at that commit, moves the clone when no run reads it or the wait is over, takes the values and stops nothing; When a new value does not decode, Then the old values and the clone stay and the reason is said once; When code changed too, when a changed key is read by a start only, or when base.hotReload is off, Then the runner restarts as before', () => {
  it('[ADHR-01] a change of the limits page alone is loaded: the clone moves, the new limit applies, the run and its session go on and nothing stops (valid)', async () => {
    const world = reloadWorld({
      stand: pendingOn([CONFIG.limitsFile]),
      state: RUNNING,
      files: filesAt(NEW, { [CONFIG.limitsFile]: LIMITS }),
    });
    const { driven, parts, wirings } = world;
    expect(await driven.until(() => detailsOf(world, 'rules-reloaded').length > 0)).toBe(true);
    expect(movesOf(world)).toStrictEqual([NEW]);
    expect(wirings.map((c) => c.knowledge.limits.lease / 60_000)).toStrictEqual([30, 45]);
    expect(parts.cell.get().startSha).toBe(NEW);
    await driven.until(() => false, 30 * TICKS_A_MINUTE);
    expect(driven.end()).toBeUndefined();
    expect(parts.cell.get().slots[0]).toMatchObject({ phase: 'running' });
    expect(detailsOf(world, 'rules-reloaded')).toHaveLength(1);
    expect(detailsOf(world, 'self-update-waits')).toStrictEqual([]);
    expect(detailsOf(world, 'stop-asked')).toStrictEqual([]);
    await stopped(world);
  });

  it('[ADHR-02] a changed config value is taken without a restart and the event names the key (valid)', async () => {
    const world = reloadWorld({
      stand: pendingOn([CONFIG_PATH]),
      files: filesAt(NEW, { [CONFIG_PATH]: 'slower' }),
      configs: { slower: { measureMinutes: 33 } },
    });
    await world.driven.until(() => detailsOf(world, 'rules-reloaded').length > 0);
    expect(world.wirings.at(-1)?.plan.config.measureMinutes).toBe(33);
    expect(detailsOf(world, 'rules-reloaded')).toMatchObject([
      { sha: NEW, paths: [CONFIG_PATH], keys: ['measureMinutes'], inUse: false },
    ]);
    await stopped(world);
  });

  it('[ADHR-03] a config with a wrong value keeps the old config and the clone, says why once, and a corrected commit is taken (invalid)', async () => {
    const good = 'c'.repeat(40);
    const world = reloadWorld({
      stand: pendingOn([CONFIG_PATH]),
      files: {
        ...filesAt(NEW, { [CONFIG_PATH]: 'broken' }),
        ...filesAt(good, { [CONFIG_PATH]: 'corrected' }),
      },
      configs: { corrected: { measureMinutes: 12 } },
    });
    const { driven } = world;
    await driven.until(() => false, 35 * TICKS_A_MINUTE);
    expect(detailsOf(world, 'rules-reload-refused')).toStrictEqual([
      { sha: NEW, problems: ['the config file has no valid base'] },
    ]);
    expect(movesOf(world)).toStrictEqual([]);
    expect(world.wirings).toHaveLength(1);
    expect(driven.end()).toBeUndefined();
    world.stand = pendingOn([CONFIG_PATH], good);
    await driven.until(() => world.wirings.length > 1, 15 * TICKS_A_MINUTE);
    expect(world.wirings.at(-1)?.plan.config.measureMinutes).toBe(12);
    await stopped(world);
  });

  it('[ADHR-04] a limits page that lost a limit keeps the old limits (invalid)', async () => {
    const world = reloadWorld({
      stand: pendingOn([CONFIG.limitsFile]),
      files: filesAt(NEW, { [CONFIG.limitsFile]: 'no limit' }),
    });
    await world.driven.until(() => detailsOf(world, 'rules-reload-refused').length > 0);
    expect(detailsOf(world, 'rules-reload-refused')).toStrictEqual([
      { sha: NEW, problems: ['the limit lease is missing or has a wrong value'] },
    ]);
    expect(world.wirings).toHaveLength(1);
    await stopped(world);
  });

  it('[ADHR-05] a change of code restarts the runner as before, with no reload (valid)', async () => {
    const world = reloadWorld({ stand: pendingOn([CODE]), state: RUNNING });
    await world.driven.until(() => world.driven.end() !== undefined, 15 * TICKS_A_MINUTE);
    expect(world.driven.end()).toMatchObject({ exit: 76, reason: 'self-update', moveTo: NEW });
    expect(detailsOf(world, 'rules-reloaded')).toStrictEqual([]);
  });

  it('[ADHR-06] a change of a page and of code in one move restarts and loads nothing before it (valid)', async () => {
    const world = reloadWorld({ stand: pendingOn([CONFIG.limitsFile, CODE]), state: RUNNING });
    await world.driven.until(() => world.driven.end() !== undefined, 15 * TICKS_A_MINUTE);
    expect(world.driven.end()).toMatchObject({ exit: 76, reason: 'self-update' });
    expect(world.wirings).toHaveLength(1);
  });

  it('[ADHR-07] a changed key that only a start reads restarts the runner and the event names the key (exceptional)', async () => {
    const world = reloadWorld({
      stand: pendingOn([CONFIG_PATH]),
      files: filesAt(NEW, { [CONFIG_PATH]: 'login' }),
      configs: { login: { trustedLogins: ['other'] } },
    });
    await world.driven.until(() => world.driven.end() !== undefined, 15 * TICKS_A_MINUTE);
    expect(world.driven.end()).toMatchObject({ exit: 76, reason: 'self-update' });
    expect(detailsOf(world, 'rules-reload-restart')).toStrictEqual([
      { sha: NEW, why: 'a start reads these config keys: trustedLogins' },
    ]);
  });

  it('[ADHR-08] with base.hotReload off a change of a page restarts the runner (valid)', async () => {
    const world = reloadWorld({
      stand: pendingOn([CONFIG.limitsFile]),
      plan: { config: hotConfig({ hotReload: false }) },
    });
    await world.driven.until(() => world.driven.end() !== undefined, 15 * TICKS_A_MINUTE);
    expect(world.driven.end()).toMatchObject({ exit: 76, reason: 'self-update' });
  });

  it('[ADHR-09] a run that finishes in the clone holds the move until base.hotReloadWaitMinutes is over, and the event says that the clone was in use (exceptional)', async () => {
    const world = reloadWorld({
      stand: pendingOn([CONFIG.limitsFile]),
      state: FINISHING,
      steps: () => ({ finishRun: () => async () => Promise.withResolvers<never>().promise }),
    });
    await world.driven.until(() => false, 9 * TICKS_A_MINUTE);
    expect(movesOf(world)).toStrictEqual([]);
    await world.driven.until(() => movesOf(world).length > 0, 3 * TICKS_A_MINUTE);
    expect(detailsOf(world, 'rules-reloaded')).toMatchObject([{ inUse: true }]);
  });

  it('[ADHR-10] a clone that has changed files is never moved and the old values stay (exceptional)', async () => {
    const world = reloadWorld({ stand: pendingOn([CONFIG.limitsFile]), status: ['M x.ts'] });
    await world.driven.until(() => detailsOf(world, 'rules-reload-failed').length > 0);
    expect(detailsOf(world, 'rules-reload-failed')).toStrictEqual([
      { sha: NEW, why: 'the clone is dirty' },
    ]);
    expect(movesOf(world)).toStrictEqual([]);
    expect(world.parts.cell.get().startSha).toBe(OLD);
    await stopped(world);
  });

  it('[ADHR-11] a drain of a person loads nothing (exceptional)', async () => {
    const world = reloadWorld({ stand: pendingOn([CONFIG.limitsFile]), state: RUNNING });
    world.parts.signals.send('SIGINT');
    await world.driven.until(() => false, 5);
    expect(world.wirings).toHaveLength(1);
    expect(detailsOf(world, 'rules-reloaded')).toStrictEqual([]);
    await stopped(world);
  });
});
