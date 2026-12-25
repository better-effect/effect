import { describe, expect, it } from '@rstest/core';
import { sampleConfig, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import {
  CONFIG_PATH,
  detailsOf,
  filesAt,
  hotConfig,
  movesOf,
  NEW,
  OLD,
  pendingOn,
  reloadWorld,
  stopped,
} from './support/reload-world.ts';
import type { ReloadWorldInput } from './support/reload-world.ts';

const CONFIG = sampleConfig();
const TICKS_A_MINUTE = 4;
const FINISHING = sampleState({ slots: [sampleSlot({ phase: 'finishing', run: sampleRun() })] });
const IN_PLACE = { config: hotConfig({ hotReload: false, hotReloadConfig: true }) };

function changedTo(
  next: NonNullable<ReloadWorldInput['configs']>[string],
  over: Partial<ReloadWorldInput> = {},
): ReturnType<typeof reloadWorld> {
  return reloadWorld({
    stand: pendingOn([CONFIG_PATH]),
    plan: IN_PLACE,
    files: filesAt(NEW, { [CONFIG_PATH]: 'next' }),
    configs: { next },
    ...over,
  });
}

describe('reload of the config in place: unit tests generated from this BDD description: Given a runner with base.hotReloadConfig on and base.hotReload off, When main changed only the config file and only value keys, Then the runner takes the values at once, also while a run reads the clone, and never moves the clone; When a key of a file, a folder or a command changed, when a page changed, or when the setting is off, Then the runner restarts as before; When a value is wrong, Then the old values stay', () => {
  it('[ADHC-01] a changed limit is taken while a run finishes in the clone, with no move of the clone and no stop (valid)', async () => {
    const world = changedTo({ measureMinutes: 33 }, { state: FINISHING });
    expect(await world.driven.until(() => detailsOf(world, 'rules-reloaded').length > 0, 8)).toBe(
      true,
    );
    expect(world.wirings.at(-1)?.plan.config.measureMinutes).toBe(33);
    expect(movesOf(world)).toStrictEqual([]);
    expect(world.parts.cell.get().startSha).toBe(NEW);
    expect(detailsOf(world, 'rules-reloaded')).toMatchObject([
      { sha: NEW, keys: ['base', 'measureMinutes'], inPlace: true },
    ]);
    await world.driven.until(() => false, 15 * TICKS_A_MINUTE);
    expect(world.driven.end()).toBeUndefined();
    expect(detailsOf(world, 'stop-asked')).toStrictEqual([]);
    await stopped(world);
  });

  it('[ADHC-02] a changed key that names a file needs a new start, because the clone holds that file (invalid)', async () => {
    const world = changedTo({ limitsFile: 'other/limits.md' });
    await world.driven.until(() => world.driven.end() !== undefined, 15 * TICKS_A_MINUTE);
    expect(world.driven.end()).toMatchObject({ exit: 76, reason: 'self-update' });
    expect(detailsOf(world, 'rules-reload-restart')).toStrictEqual([
      { sha: NEW, why: 'these config keys need a new start: limitsFile' },
    ]);
  });

  it('[ADHC-03] a page beside the config restarts the runner, and so does the config with the setting off (valid)', async () => {
    const mixed = changedTo({}, { stand: pendingOn([CONFIG_PATH, CONFIG.limitsFile]) });
    const off = changedTo({}, { plan: { config: hotConfig({ hotReload: false }) } });
    for (const world of [mixed, off]) {
      await world.driven.until(() => world.driven.end() !== undefined, 15 * TICKS_A_MINUTE);
      expect(world.driven.end()).toMatchObject({ exit: 76, reason: 'self-update' });
      expect(detailsOf(world, 'rules-reloaded')).toStrictEqual([]);
    }
  });

  it('[ADHC-04] a config that does not decode keeps the old values and the runner (exceptional)', async () => {
    const world = changedTo({}, { configs: {} });
    await world.driven.until(() => detailsOf(world, 'rules-reload-refused').length > 0);
    await world.driven.until(() => false, 15 * TICKS_A_MINUTE);
    expect(detailsOf(world, 'rules-reload-refused')).toHaveLength(1);
    expect(world.parts.cell.get().startSha).not.toBe(NEW);
    expect(movesOf(world)).not.toContain(OLD);
    expect(world.driven.end()).toBeUndefined();
    await stopped(world);
  });
});
