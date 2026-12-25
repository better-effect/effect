import { describe, expect, it } from '@rstest/core';
import {
  sampleConfig,
  sampleFlags,
  samplePlan,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { BaseStand } from '@better-effect/zf-worktrees';
import type { DirectorConfig } from '@better-effect/zf-model';
import { selfDrainLimitMs } from '../src/loop-self-drain.ts';
import { selfUpdateSignal } from '../src/self-update.ts';
import { exitCodeOf } from '../src/stop-policy.ts';
import type { StopSignal } from '../src/steps.ts';
import { drive, TEXTS } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';

const SHA = 'a'.repeat(40);
const PENDING: BaseStand = {
  mainSha: SHA,
  dirty: [],
  newerSelf: true,
  behind: true,
  pendingSelf: true,
  changed: ['ze-factory/apps/cli/src/main.ts'],
};
const WORKING = sampleSlot({ phase: 'running', run: sampleRun() });
const BOUND_TICKS = 60;

function configOf(minutes: number | undefined): DirectorConfig {
  const config = sampleConfig();
  return {
    ...config,
    base: {
      ...config.base,
      selfUpdateStop: 'drain',
      ...(minutes === undefined ? {} : { selfUpdateDrainMinutes: minutes }),
    },
  };
}

function rig(minutes: number | undefined, signals: StopSignal[], runs = true): TestDeps {
  const plan = samplePlan({ config: configOf(minutes), flags: sampleFlags({}) });
  const parts: TestDeps = testDeps({
    steps: {
      ...quietSteps(),
      standOnBase: () => done(PENDING),
      selfUpdateDue: () => done(selfUpdateSignal(plan, parts.cell.get())),
      drain: () => done('running'),
      applyStop: (input) => {
        signals.push(input.signal);
        return done(undefined);
      },
    },
    texts: TEXTS,
    plan,
    state: sampleState({ slots: runs ? [WORKING] : [] }),
  });
  return parts;
}

describe('self update drain bound: unit tests generated from this BDD description: Given a runner that drains for a self update, a config key base.selfUpdateDrainMinutes and live runs, When the drain lasts longer than the key says, Then the runner raises the signal to now with the reason self-update, prints one line, logs self-update-drain-timeout and ends with code 75, while a drain under the bound, a drain with no live run, a missing key and a drain for another reason are left alone (ADSB-05)', () => {
  it('[ADSB-01] a drain over the bound raises the signal to now with the reason self-update, logs the timeout once and ends with the reason that maps to the exit code 75 (valid)', async () => {
    const signals: StopSignal[] = [];
    const parts = rig(10, signals);
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined, BOUND_TICKS)).toBe(true);
    expect(driven.end()?.reason).toBe('self-update');
    expect(exitCodeOf(driven.end()?.reason ?? 'now')).toBe(75);
    expect(signals.map((signal) => [signal.kind, signal.reason])).toStrictEqual([
      ['drain', 'self-update'],
      ['now', 'self-update'],
    ]);
    expect(
      parts.log.events.filter((event) => event.event === 'self-update-drain-timeout'),
    ).toStrictEqual([{ event: 'self-update-drain-timeout', detail: { minutes: 10, runs: 1 } }]);
    expect(parts.steps.calls.filter((call) => call === 'stopNow')).toHaveLength(1);
  });

  it('[ADSB-02] a drain under the bound keeps waiting and logs no timeout (valid)', async () => {
    const signals: StopSignal[] = [];
    const parts = rig(10, signals);
    const driven = drive(parts);
    await driven.until(() => false, 30);
    expect(driven.end()).toBeUndefined();
    expect(parts.steps.calls).not.toContain('stopNow');
    expect(parts.log.events.map((event) => event.event)).not.toContain('self-update-drain-timeout');
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADSB-03] with no key the drain has no bound, as before (invalid)', async () => {
    const parts = rig(undefined, []);
    const driven = drive(parts);
    await driven.until(() => false, BOUND_TICKS + 40);
    expect(driven.end()).toBeUndefined();
    expect(parts.log.events.map((event) => event.event)).not.toContain('self-update-drain-timeout');
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADSB-04] the limit reads the key in minutes with no ceiling, and a zero or a missing key gives none (valid, exceptional)', () => {
    const limit = (minutes: number | undefined): number | undefined =>
      selfDrainLimitMs(configOf(minutes));
    expect(limit(10)).toBe(600_000);
    expect(limit(100_000_000)).toBe(6_000_000_000_000);
    expect(limit(0)).toBeUndefined();
    expect(limit(undefined)).toBeUndefined();
  });

  it('[ADSB-05] a drain for another reason is no concern of the bound (invalid)', async () => {
    const signals: StopSignal[] = [];
    const parts = rig(10, signals);
    const steps = {
      ...parts.steps,
      standOnBase: () => done({ ...PENDING, newerSelf: false, pendingSelf: false }),
      selfUpdateDue: () => done(undefined),
      capsReached: () => ({
        kind: 'drain' as const,
        by: 'cap' as const,
        reason: 'cap' as const,
        why: 'max items',
      }),
    };
    const other = testDeps({
      steps,
      texts: TEXTS,
      plan: parts.plan,
      state: sampleState({ slots: [WORKING] }),
    });
    const driven = drive(other);
    await driven.until(() => false, BOUND_TICKS);
    expect(other.log.events.map((event) => event.event)).not.toContain('self-update-drain-timeout');
    other.signals.send('SIGINT');
    other.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });
});
