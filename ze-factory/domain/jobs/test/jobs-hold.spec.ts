import { describe, expect, it } from '@rstest/core';
import {
  holdPolicyOf,
  isoOf,
  DEFAULT_TUNING,
  startedHold,
  probeStarted,
} from '@better-effect/zf-model';
import type { HoldRecord, SlotRecord } from '@better-effect/zf-model';
import { sampleRun, sampleState, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { jobRef } from '../src/job-lease.ts';
import { dueJobs } from '../src/jobs.ts';
import { jobSlot } from '../src/testkit/job-rig.ts';

const NOW = SAMPLE_TIME;
const POLICY = holdPolicyOf(DEFAULT_TUNING.breakers, 'runner', 'tracker-down');

function leased(): SlotRecord {
  return {
    ...jobSlot('sweep'),
    run: sampleRun({
      issue: 900,
      state: 'job',
      claimRef: jobRef('sweep'),
      leaseUntil: isoOf(NOW + 10 * 60_000),
    }),
  };
}

function held(cause: HoldRecord['cause'], probing: boolean): readonly HoldRecord[] {
  const started = startedHold([], {
    scope: 'runner',
    cause,
    evidence: 'x',
    now: NOW,
    policy: POLICY,
  });
  return probing ? probeStarted(started, { scope: 'runner', cause }) : started;
}

describe('job passes under a runner hold: unit tests generated from this BDD description: Given a job slot that holds its lease and is due, When the runner holds, Then no pass is due while a runner hold waits, a probing half-open hold lets the job pass go, and a vendor or slot hold of another scope does not stop the job', () => {
  it('[JPK-01] a runner hold makes no job pass due (valid)', () => {
    const state = sampleState({ slots: [leased()], holds: held('tracker-down', false) });
    expect(dueJobs(state, NOW, new Set())).toStrictEqual([]);
    expect(dueJobs({ ...state, holds: [] }, NOW, new Set())).toStrictEqual(['mbp-sweep']);
  });

  it('[JPK-02] a probing half-open runner hold lets the job pass go, and a probing hold of another cause does not exist (invalid)', () => {
    const open = sampleState({ slots: [leased()], holds: held('failed-runs', true) });
    expect(dueJobs(open, NOW, new Set())).toStrictEqual(['mbp-sweep']);
    const closed = sampleState({ slots: [leased()], holds: held('failed-runs', false) });
    expect(dueJobs(closed, NOW, new Set())).toStrictEqual([]);
  });

  it('[JPK-03] a hold of a vendor or of a slot does not stop the job, and a state with no holds field is no hold (exceptional)', () => {
    const vendor = startedHold([], {
      scope: 'vendor:openai',
      cause: 'provider-limited',
      evidence: 'x',
      now: NOW,
      policy: POLICY,
    });
    expect(
      dueJobs(sampleState({ slots: [leased()], holds: vendor }), NOW, new Set()),
    ).toStrictEqual(['mbp-sweep']);
    const plain = sampleState({ slots: [leased()] });
    expect(plain.holds).toBeUndefined();
    expect(dueJobs(plain, NOW, new Set())).toStrictEqual(['mbp-sweep']);
  });
});
