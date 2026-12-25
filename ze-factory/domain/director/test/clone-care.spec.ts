import { op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GitError, serialLock } from '@better-effect/zf-model';
import type { CloneCareConfig, SerialLock } from '@better-effect/zf-model';
import { fakeGit, fakeLog } from '@better-effect/zf-testkit';
import { cloneCareOf } from '../src/clone-care.ts';
import { GB } from '../src/housekeeping.ts';
import { housekeepingStepOf } from '../src/housekeeping-steps.ts';
import type { HousekeepingPorts } from '../src/housekeeping-steps.ts';
import { NO_CLEANUP } from '../src/worktree-cleanup.ts';
import { done } from './support/quiet-steps.ts';

const HOUR = 3_600_000;
const START = 100 * 24 * HOUR;
const CONFIG: CloneCareConfig = {
  everyHours: 6,
  mergedBranches: ['issue-*'],
  mergedBranchDays: 7,
};

function rigOf(config: Partial<CloneCareConfig> = {}, names: readonly string[] = ['issue-1']) {
  const git = fakeGit({ mergedBranches: names });
  const log = fakeLog();
  const clock = { at: START };
  const locked: string[] = [];
  const inner = serialLock();
  const lock: SerialLock = {
    run: (work) => {
      locked.push('in');
      return inner.run(work);
    },
  };
  const care = cloneCareOf(
    {
      git,
      lock,
      log,
      now: () => clock.at,
      baseRef: 'origin/main',
      config: { ...CONFIG, ...config },
    },
    { dueAt: undefined },
  );
  const at = async (hours: number) => {
    clock.at = START + hours * HOUR;
    return (await run(care())).kind;
  };
  const verbs = (): readonly string[] => git.calls.map((call) => call.method);
  return { git, log, locked, care, at, verbs };
}

function portsOf(over: Partial<HousekeepingPorts>): HousekeepingPorts {
  return {
    log: fakeLog(),
    now: () => 0,
    runFolders: () => done(0),
    cleanup: () => done(NO_CLEANUP),
    branches: () => done({ all: 1, merged: 1 }),
    freeBytes: () => done<number | undefined>(50 * GB),
    minFreeGb: 20,
    holdDiskLow: () => done(undefined),
    daily: () => done(undefined),
    ...over,
  };
}

describe('clone care: unit tests generated from this BDD description: Given a runner with a clone care config, When the full housekeeping passes come, Then the first care comes an hour after the first pass and the next ones after the hours of the config, each one removes the merged branches under the lock and then packs the clone (ADCC-01), the ask holds the patterns, the base ref and the age (ADCC-02), zero hours do nothing (ADCC-03), a failed delete packs nothing and waits for the next time (ADCC-04), and a housekeeping pass runs it only when it is full and the disk is not low, with a failure logged as a failed step (ADCC-05)', () => {
  it('[ADCC-01] the care waits an hour, runs once, and runs again after six hours (valid)', async () => {
    const rig = rigOf();
    await rig.at(0);
    await rig.at(0.9);
    expect(rig.verbs()).toStrictEqual([]);
    await rig.at(1);
    expect(rig.verbs()).toStrictEqual(['removeMergedBranches', 'maintain']);
    expect(rig.locked).toStrictEqual(['in']);
    await rig.at(6.9);
    expect(rig.verbs()).toHaveLength(2);
    await rig.at(7);
    expect(rig.verbs()).toHaveLength(4);
  });

  it('[ADCC-02] the ask names the patterns, the base ref and the time a week ago, and the event names at most 20 branches (valid)', async () => {
    const names = Array.from({ length: 25 }, (_, at) => `issue-${String(at)}`);
    const rig = rigOf({}, names);
    await rig.at(0);
    await rig.at(2);
    expect(rig.git.calls[0]?.args).toStrictEqual([
      {
        patterns: ['issue-*'],
        mergedInto: 'origin/main',
        before: START + 2 * HOUR - 7 * 24 * HOUR,
      },
    ]);
    expect(rig.log.events).toStrictEqual([
      expect.objectContaining({
        event: 'clone-care',
        detail: { branchesRemoved: 25, branches: names.slice(0, 20), ms: 0 },
      }),
    ]);
  });

  it('[ADCC-03] zero hours turn the care off (invalid)', async () => {
    const rig = rigOf({ everyHours: 0 });
    for (const hours of [0, 1, 48]) expect(await rig.at(hours)).toBe('ok');
    expect(rig.verbs()).toStrictEqual([]);
  });

  it('[ADCC-04] a failed delete ends the care with no packing and no event, and the next try comes after the hours of the config (exceptional)', async () => {
    const rig = rigOf();
    await rig.at(0);
    rig.git.failNext('removeMergedBranches', 'cannot lock ref');
    expect(await rig.at(1)).toBe('failure');
    expect(rig.verbs()).toStrictEqual(['removeMergedBranches']);
    expect(rig.log.events).toStrictEqual([]);
    expect(await rig.at(2)).toBe('ok');
    expect(rig.verbs()).toHaveLength(1);
    expect(await rig.at(7)).toBe('ok');
    expect(rig.verbs()).toStrictEqual(['removeMergedBranches', 'removeMergedBranches', 'maintain']);
  });

  it('[ADCC-05] a full pass runs the care, a light pass and a pass with low disk do not, and a failure is a failed step (valid, invalid, exceptional)', async () => {
    const counted = { runs: 0 };
    const cloneCare = () =>
      op('counted')(async () => {
        counted.runs += 1;
        return Promise.resolve(undefined);
      });
    const step = housekeepingStepOf(portsOf({ cloneCare }), { fullAt: undefined });
    const full = await run(step({ now: 10 * HOUR }));
    expect(full.kind === 'ok' ? Object.keys(full.value.steps) : []).toContain('cloneCare');
    await run(step({ now: 10 * HOUR + 600_000 }));
    expect(counted.runs).toBe(1);
    const low = portsOf({ cloneCare, freeBytes: () => done<number | undefined>(GB) });
    await run(housekeepingStepOf(low, { fullAt: undefined })({ now: 10 * HOUR }));
    expect(counted.runs).toBe(1);
    const failing = () =>
      op<{ errors: GitError }>('failing-care')(async (ctx) =>
        Promise.resolve(ctx.fail(new GitError({ message: 'no space', args: [], stderr: '' }))),
      );
    const broken = housekeepingStepOf(portsOf({ cloneCare: failing }), { fullAt: undefined });
    const failed = await run(broken({ now: 10 * HOUR }));
    expect(failed.kind === 'ok' ? failed.value.failed : []).toStrictEqual(['clone-care']);
  });
});
