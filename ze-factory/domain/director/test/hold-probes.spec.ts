import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CHECK_LIMIT_MS, DEFAULT_TUNING, holdPolicyOf, startedHold } from '@better-effect/zf-model';
import type { HoldCause, HoldRecord } from '@better-effect/zf-model';
import {
  SAMPLE_TIME,
  fakeFiles,
  fakeGit,
  fakeTracker,
  sampleIssue,
  sampleState,
} from '@better-effect/zf-testkit';
import { runProbe } from '../src/hold-probes.ts';
import type { ProbePorts } from '../src/hold-probes.ts';
import type { ProbeResult } from '../src/steps.ts';
import { done } from './support/quiet-steps.ts';

const NOW = SAMPLE_TIME;
const GIB = 2 ** 30;
const PLENTY = 500 * GIB;

function recordOf(cause: HoldCause): HoldRecord {
  const [made] = startedHold([], {
    scope: 'runner',
    cause,
    evidence: 'seed',
    now: NOW,
    policy: holdPolicyOf(DEFAULT_TUNING.breakers, 'runner', cause),
  });
  if (made === undefined) return panic(new Error('no record'));
  return made;
}

interface Rig {
  readonly ports: ProbePorts;
  readonly tracker: ReturnType<typeof fakeTracker>;
  readonly git: ReturnType<typeof fakeGit>;
}

function rigOf(
  patch: Partial<ProbePorts> = {},
  space: { readonly free: number | undefined } = { free: PLENTY },
): Rig {
  const state = sampleState();
  const clock = fakeClock({ now: NOW, sleep: 'virtual' });
  const tracker = fakeTracker(
    {
      repository: state.repository,
      login: state.login,
      sweepLog: state.sweepLog.issue,
      issues: [sampleIssue({ number: state.sweepLog.issue })],
    },
    clock,
  );
  const git = fakeGit({ remote: { main: 'a'.repeat(40) } });
  const files = fakeFiles({ state, freeBytes: space.free });
  return {
    tracker,
    git,
    ports: {
      now: NOW,
      tracker,
      git,
      files,
      startRefusal: undefined,
      mainClone: state.mainClone,
      baseRef: 'main',
      login: state.login,
      sweepIssue: state.sweepLog.issue,
      minFreeGb: 20,
      ...patch,
    },
  };
}

async function probed(cause: HoldCause, ports: ProbePorts): Promise<ProbeResult> {
  const result = await run(runProbe(recordOf(cause), ports), {});
  if (result.kind !== 'ok') return panic(new Error(`probe ended ${result.kind}`));
  return result.value;
}

function writesOf(rig: Rig): readonly string[] {
  return rig.tracker.calls
    .map((call) => call.method)
    .filter((method) => method !== 'login' && method !== 'issue');
}

describe('hold probes: unit tests generated from this BDD description: Given a hold of each runner cause and fake tracker, git and file ports, When its probe runs, Then it passes when the cheap read works and fails with a short reason when it does not, a probe that is late or throws is a failed probe, a cause with no probe waits, and no probe writes to the tracker', () => {
  it('[ADHD-20] tracker-down passes when the login call works and fails when it does not (valid, invalid)', async () => {
    const rig = rigOf();
    expect(await probed('tracker-down', rig.ports)).toStrictEqual({ kind: 'passed' });
    rig.tracker.failNext('login', 'outage');
    const failed = await probed('tracker-down', rig.ports);
    expect(failed).toMatchObject({ kind: 'failed' });
    expect(writesOf(rig)).toStrictEqual([]);
  });

  it('[ADHD-21] credentials passes when the login is the login of the state and fails for another login (valid, invalid)', async () => {
    const rig = rigOf();
    expect(await probed('credentials', rig.ports)).toStrictEqual({ kind: 'passed' });
    const other = rigOf({ login: 'somebody-else' });
    expect(await probed('credentials', other.ports)).toStrictEqual({
      kind: 'failed',
      evidence: 'the login of the token changed',
    });
    expect(writesOf(rig)).toStrictEqual([]);
  });

  it('[ADHD-22] permission passes when the sweep log issue can be read and fails when it cannot (valid, invalid)', async () => {
    const rig = rigOf();
    expect(await probed('permission', rig.ports)).toStrictEqual({ kind: 'passed' });
    rig.tracker.failNext('issue', 'permission-denied');
    expect(await probed('permission', rig.ports)).toMatchObject({ kind: 'failed' });
    expect(writesOf(rig)).toStrictEqual([]);
  });

  it('[ADHD-23] git-remote-down passes when the remote head can be read and fails when it cannot (valid, invalid)', async () => {
    const rig = rigOf();
    expect(await probed('git-remote-down', rig.ports)).toStrictEqual({ kind: 'passed' });
    rig.git.failNext('remoteRefs', 'fatal: unable to access');
    expect(await probed('git-remote-down', rig.ports)).toMatchObject({ kind: 'failed' });
  });

  it('[ADHD-34] [regression] the remote half of a probe asks the remote for the base branch with remoteRefs, which has no memory, and never reads remoteHead (valid, exceptional)', async () => {
    const rig = rigOf({ baseRef: 'origin/main' });
    expect(await probed('git-remote-down', rig.ports)).toStrictEqual({ kind: 'passed' });
    expect(await probed('environment', rig.ports)).toStrictEqual({ kind: 'passed' });
    const odd = rigOf({ baseRef: 'origin/odd name' });
    expect(await probed('git-remote-down', odd.ports)).toStrictEqual({ kind: 'passed' });
    const calls = [...rig.git.calls, ...odd.git.calls].map((call) => [call.method, ...call.args]);
    expect(calls).toStrictEqual([
      ['remoteRefs', 'refs/heads/main'],
      ['remoteRefs', 'refs/heads/main'],
      ['remoteRefs', 'refs/heads/main'],
    ]);
  });

  it('[ADHD-24] gate-tools passes when no gate start gives a finding and fails with the first finding (valid, invalid)', async () => {
    const asked: string[] = [];
    const clean = rigOf({
      startRefusal: (state) => {
        asked.push(state);
        return done(undefined);
      },
    });
    expect(await probed('gate-tools', clean.ports)).toStrictEqual({ kind: 'passed' });
    expect(asked).toStrictEqual(['red', 'green', 'plan']);
    const broken = rigOf({
      startRefusal: (state) =>
        done(state === 'green' ? 'preflight: the program pnpm is not found' : undefined),
    });
    expect(await probed('gate-tools', broken.ports)).toStrictEqual({
      kind: 'failed',
      evidence: 'preflight: the program pnpm is not found',
    });
  });

  it('[ADHD-25] runner-fault runs the same gate start check, and a world with no check passes (valid, invalid)', async () => {
    const broken = rigOf({ startRefusal: () => done('config refused') });
    expect(await probed('runner-fault', broken.ports)).toStrictEqual({
      kind: 'failed',
      evidence: 'config refused',
    });
    expect(await probed('runner-fault', rigOf().ports)).toStrictEqual({ kind: 'passed' });
  });

  it('[ADHD-26] disk-low passes at the free space of the config and above, and fails below it or when the space cannot be read (valid, invalid, exceptional)', async () => {
    expect(await probed('disk-low', rigOf({}, { free: 20 * GIB }).ports)).toStrictEqual({
      kind: 'passed',
    });
    expect(await probed('disk-low', rigOf({}, { free: 20 * GIB - 1 }).ports)).toStrictEqual({
      kind: 'failed',
      evidence: '19 GB free',
    });
    expect(await probed('disk-low', rigOf({}, { free: undefined }).ports)).toStrictEqual({
      kind: 'failed',
      evidence: 'the free space cannot be read',
    });
  });

  it('[ADHD-27] self-update and base-move wait one hour and call no port (valid)', async () => {
    const rig = rigOf();
    for (const cause of ['self-update', 'base-move'] as const) {
      expect(await probed(cause, rig.ports)).toStrictEqual({
        kind: 'later',
        notBefore: NOW + 3_600_000,
      });
    }
    expect(rig.tracker.calls).toHaveLength(0);
  });

  it('[ADHD-28] a cause with no probe yet waits 15 minutes (exceptional)', async () => {
    expect(await probed('failed-runs', rigOf().ports)).toStrictEqual({
      kind: 'later',
      notBefore: NOW + 900_000,
    });
  });

  it('[ADHD-29] a port that is late gives failed with probe-late (exceptional)', async () => {
    const clock = fakeClock({ now: NOW, sleep: 'virtual' });
    const slow: Op<string> = op('slow-login')(async (task) => {
      await clock.sleep(10 * CHECK_LIMIT_MS, { signal: task.signal });
      return 'x';
    });
    const base = rigOf();
    const rig = rigOf({ tracker: { login: () => slow, issue: base.tracker.issue } });
    const pending = run(runProbe(recordOf('tracker-down'), rig.ports), {}, { clock });
    await clock.advance(CHECK_LIMIT_MS + 1000);
    const result = await pending;
    expect(result).toStrictEqual({ kind: 'ok', value: { kind: 'failed', evidence: 'probe-late' } });
  });

  it('[ADHD-30] a port that throws gives failed with the defect text (exceptional)', async () => {
    const throwing: Op<string> = op('throwing-login')(async () => {
      await Promise.resolve();
      return panic(new Error('port exploded'));
    });
    const base = rigOf();
    const rig = rigOf({ tracker: { login: () => throwing, issue: base.tracker.issue } });
    const result = await probed('tracker-down', rig.ports);
    expect(result).toMatchObject({ kind: 'failed' });
    expect(JSON.stringify(result)).toContain('port exploded');
  });

  it('[ADHD-31] a token in the text of a failed probe is cut out of the evidence (exceptional)', async () => {
    const leaking: Op<string> = op('leaking-login')(async () => {
      await Promise.resolve();
      return panic(new Error('bad token ghp_abcdefghijklmnopqrstuvwxyz0123456789'));
    });
    const base = rigOf();
    const rig = rigOf({ tracker: { login: () => leaking, issue: base.tracker.issue } });
    const result = await probed('tracker-down', rig.ports);
    expect(JSON.stringify(result)).toContain('[token]');
    expect(JSON.stringify(result)).not.toContain('ghp_abc');
  });

  it('[ADHD-32] environment passes when the login and the remote head answer, and fails when one of them does not, with no write (valid, invalid, regression)', async () => {
    const rig = rigOf();
    expect(await probed('environment', rig.ports)).toStrictEqual({ kind: 'passed' });
    expect(rig.tracker.calls.map((call) => call.method)).toStrictEqual(['login']);
    rig.tracker.failNext('login', 'outage');
    expect(await probed('environment', rig.ports)).toMatchObject({ kind: 'failed' });
    rig.git.failNext('remoteRefs', 'fatal: unable to access');
    expect(await probed('environment', rig.ports)).toMatchObject({ kind: 'failed' });
    expect(await probed('environment', rig.ports)).toStrictEqual({ kind: 'passed' });
    expect(writesOf(rig)).toStrictEqual([]);
  });

  it('[ADHD-33] a spent quota makes tracker-down and environment wait for the reset time with no call, and a reset that has passed or a quota that is left probes (valid, invalid)', async () => {
    const base = rigOf();
    const withBudget = (remaining: number, resetAt: number) =>
      rigOf({
        tracker: {
          login: base.tracker.login,
          issue: base.tracker.issue,
          budget: () => ({ limit: 5000, remaining, resetAt, low: remaining < 500 }),
        },
      });
    const resetAt = NOW + 7 * 60_000;
    for (const cause of ['tracker-down', 'environment'] as const) {
      expect(await probed(cause, withBudget(0, resetAt).ports)).toStrictEqual({
        kind: 'later',
        notBefore: resetAt,
      });
    }
    expect(base.tracker.calls).toHaveLength(0);
    expect(await probed('tracker-down', withBudget(0, NOW).ports)).toStrictEqual({
      kind: 'passed',
    });
    expect(await probed('tracker-down', withBudget(1, resetAt).ports)).toStrictEqual({
      kind: 'passed',
    });
    expect(base.tracker.calls.map((call) => call.method)).toStrictEqual(['login', 'login']);
  });
});
