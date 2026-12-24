import { describe, expect, it } from '@rstest/core';
import {
  DIRECTOR_SIDE_CAUSES,
  DIRECTOR_SIDE_PREFIXES,
  TRANSIENT_CAUSES,
  TRANSIENT_PREFIXES,
  environmentHoldCauseOf,
  isUncountedCause,
  runEndClassOf,
} from '../src/index.ts';

const PREFIXED = [...DIRECTOR_SIDE_PREFIXES, ...TRANSIENT_PREFIXES].map((prefix) => `${prefix}: x`);

describe('run class: unit tests generated from this BDD description: Given the outcome and the cause of a run end, When the runner classes the end, Then only a failure of the model or of the item counts as model, a fault of the machine, the tracker, the git remote or the runner counts as environment, a stop is a person, and a good end has no class', () => {
  it('[ADRN-01] every director-side cause except permission-denied is an environment end (valid)', () => {
    const causes = DIRECTOR_SIDE_CAUSES.filter((cause) => cause !== 'permission-denied');
    expect(causes.length).toBeGreaterThan(20);
    for (const cause of causes)
      expect([cause, runEndClassOf('failed', cause)]).toStrictEqual([cause, 'environment']);
  });

  it('[ADRN-02] every transient cause is an environment end (valid)', () => {
    for (const cause of TRANSIENT_CAUSES)
      expect([cause, runEndClassOf('failed', cause)]).toStrictEqual([cause, 'environment']);
  });

  it('[ADRN-03] every director-side and transient prefix with a text after it is an environment end (valid)', () => {
    expect(PREFIXED).toContain('gate-remote-unreachable: x');
    for (const cause of PREFIXED)
      expect([cause, runEndClassOf('failed', cause)]).toStrictEqual([cause, 'environment']);
  });

  it('[ADRN-04] permission-denied that the probe did not confirm is a model end, with the model causes result-invalid, no-result, hung-tool and active-run (valid)', () => {
    for (const cause of [
      'permission-denied',
      'result-invalid',
      'no-result',
      'hung-tool',
      'active-run',
      'stuck',
      'pass-too-long',
    ]) {
      expect([cause, runEndClassOf('failed', cause)]).toStrictEqual([cause, 'model']);
    }
  });

  it('[ADRN-05] a failed end with no cause and one with a cause nobody knows are model ends (invalid)', () => {
    expect(runEndClassOf('failed', undefined)).toBe('model');
    expect(runEndClassOf('failed', 'a thing nobody listed')).toBe('model');
  });

  it('[ADRN-06] the stop of a person is person, and the good ends have no class (valid)', () => {
    expect(runEndClassOf('stopped', 'stopped-by-a-person')).toBe('person');
    for (const outcome of [
      'completed',
      'handed-off',
      'paused',
      'needs-input',
      'ownership-lost',
    ] as const) {
      expect([outcome, runEndClassOf(outcome, undefined)]).toStrictEqual([outcome, 'none']);
    }
  });

  it('[ADRN-07] a blocked end is environment only when the cause starts environment: and none otherwise (exceptional)', () => {
    expect(runEndClassOf('blocked', 'environment: npm down')).toBe('environment');
    expect(runEndClassOf('blocked', 'needs a design call')).toBe('none');
    expect(runEndClassOf('blocked', undefined)).toBe('none');
    expect(runEndClassOf('failed', 'gate-remote-unreachable: preflight')).toBe('environment');
  });

  it('[ADRN-08] isUncountedCause and environmentHoldCauseOf map the causes to the hold causes of the plan (valid)', () => {
    expect(isUncountedCause('gate-remote-unreachable: preflight')).toBe(true);
    expect(isUncountedCause('result-invalid')).toBe(false);
    expect(isUncountedCause(undefined)).toBe(false);
    const rows: readonly (readonly [string, string])[] = [
      ['outage', 'tracker-down'],
      ['rate-limited', 'tracker-down'],
      ['stale', 'tracker-down'],
      ['ownership-unknown: lease read', 'tracker-down'],
      ['base-unavailable: fetch', 'git-remote-down'],
      ['worktree-add-failed', 'git-remote-down'],
      ['gate-failed: git fetch', 'git-remote-down'],
      ['gate-remote-unreachable: preflight', 'git-remote-down'],
      ['gate-tool-fault: log', 'gate-tools'],
      ['prepare-failed: install', 'gate-tools'],
      ['died', 'environment'],
      ['environment: npm down', 'environment'],
    ];
    expect(rows.map(([cause]) => environmentHoldCauseOf(cause))).toStrictEqual(
      rows.map(([, hold]) => hold),
    );
  });

  it('[ADRN-10] a failed read of the tracker holds as tracker-down and a git fetch that a gate reports as a tool fault holds as git-remote-down, so both holds have a cheap probe (valid, invalid, regression)', () => {
    const rows: readonly (readonly [string, string])[] = [
      ['snapshot-unreadable', 'tracker-down'],
      ['release-unknown', 'tracker-down'],
      ['ownership-unknown: unrecognized', 'tracker-down'],
      [
        'gate-tool-fault: plan-base: git fetch: git --git-dir=/x/.git fetch origin',
        'git-remote-down',
      ],
      ['gate-tool-fault: preflight: git ls-remote origin: timed out', 'git-remote-down'],
      ['gate-tool-fault: lint: git status failed', 'gate-tools'],
      ['gate-tool-fault: plan-base: ran longer than its limit', 'gate-tools'],
      ['session-lost', 'environment'],
    ];
    expect(rows.map(([cause]) => environmentHoldCauseOf(cause))).toStrictEqual(
      rows.map(([, hold]) => hold),
    );
    for (const cause of ['snapshot-unreadable', 'release-unknown']) {
      expect([cause, runEndClassOf('failed', cause)]).toStrictEqual([cause, 'environment']);
    }
  });

  it('[ADRN-09] a stall that the runner sees from the herdr-core status, the telemetry or the silence of the provider is an environment end, not a failure of the model (valid)', () => {
    for (const cause of ['unknown-state', 'silent-run', 'hung-model']) {
      expect([cause, runEndClassOf('failed', cause)]).toStrictEqual([cause, 'environment']);
      expect([cause, isUncountedCause(cause)]).toStrictEqual([cause, true]);
    }
  });
});
