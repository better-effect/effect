import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import {
  DEFAULT_TUNING,
  ITEM_FAILURE_WINDOW_MS,
  holdPolicyOf,
  isoOf,
  startedHold,
} from '@better-effect/zf-model';
import type { HoldCause, HoldRecord, HoldScope } from '@better-effect/zf-model';
import { SAMPLE_TIME, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { samplePlan } from '@better-effect/zf-testkit';
import { startStateOf } from '../src/loop-start.ts';

const NOW = SAMPLE_TIME + 3_600_000;
const HOUR = 3_600_000;

function startOf(previous: ReturnType<typeof sampleState>, restart = true) {
  return startStateOf({
    plan: samplePlan(restart ? { restart: true } : {}),
    now: NOW,
    startSha: 'a',
    failureWindowMs: ITEM_FAILURE_WINDOW_MS,
    machine: 'mbp',
    prefix: 'mbp',
    previous,
  });
}

function hold(scope: HoldScope, cause: HoldCause, patch: Partial<HoldRecord> = {}): HoldRecord {
  const [made] = startedHold([], {
    scope,
    cause,
    evidence: 'seed',
    now: SAMPLE_TIME,
    policy: holdPolicyOf(DEFAULT_TUNING.breakers, scope, cause),
  });
  if (made === undefined) return panic(new Error('no record'));
  return { ...made, nextProbeAt: isoOf(NOW + HOUR), ...patch };
}

describe('start state: unit tests generated from this BDD description: Given the state file of an earlier start of the same repository with holds, counters and runs, When the runner starts again, Then the holds stay, the runner holds are due at once and not probing, the holds of a self-update and of a base move are dropped, the slot and vendor holds keep their time, the counters keep their windows, and a run with no target branch takes the branch of its worktree', () => {
  it('[ADHD-110] a runner hold stays and is due at once, and its probe flag is cleared (valid)', () => {
    const kept = startOf(
      sampleState({ holds: [hold('runner', 'credentials', { probing: true })] }),
    );
    expect(kept.holds).toHaveLength(1);
    expect(kept.holds?.[0]).toMatchObject({
      scope: 'runner',
      cause: 'credentials',
      probing: false,
      nextProbeAt: isoOf(NOW),
    });
  });

  it('[ADHD-111] the runner holds of a self-update and a base move are dropped (invalid)', () => {
    const kept = startOf(
      sampleState({
        holds: [
          hold('runner', 'self-update'),
          hold('runner', 'base-move'),
          hold('runner', 'credentials'),
        ],
      }),
    );
    expect(kept.holds?.map((record) => record.cause)).toStrictEqual(['credentials']);
  });

  it('[ADHD-112] a slot hold and a vendor hold keep their probe time (valid)', () => {
    const slotHold = hold('slot:mbp-worker-1', 'model-failures');
    const vendorHold = hold('vendor:claude', 'provider-limited');
    const kept = startOf(sampleState({ holds: [slotHold, vendorHold] }));
    expect(kept.holds?.map((record) => record.nextProbeAt)).toStrictEqual([
      isoOf(NOW + HOUR),
      isoOf(NOW + HOUR),
    ]);
  });

  it('[ADHD-116] a vendor hold that an older runner started for the error of one session is dropped, also when a failed probe run wrote its evidence, and a hold with a statement of the provider or with three slots stays (invalid, exceptional)', () => {
    const kept = startOf(
      sampleState({
        holds: [
          hold('vendor:anthropic', 'provider-limited', { evidence: 'agent-error' }),
          hold('vendor:deepseek', 'provider-limited', {
            evidence: 'the probe run ended as environment',
            attempt: 2,
          }),
          hold('vendor:openai', 'provider-limited', { evidence: 'usage-limit' }),
          hold('vendor:xai', 'provider-limited', {
            evidence: 'agent-error on 3 slots in 10 minutes',
          }),
        ],
      }),
    );
    expect(kept.holds?.map((record) => record.scope)).toStrictEqual([
      'vendor:openai',
      'vendor:xai',
    ]);
  });

  it('[ADHD-113] a state with no holds field starts with no holds field (exceptional)', () => {
    const kept = startOf(sampleState());
    expect(kept.holds).toBeUndefined();
  });

  it('[ADHD-114] a run with no target branch takes the branch of its worktree (valid)', () => {
    const run = sampleRun({
      worktree: {
        path: '/w',
        name: 'w',
        branch: 'issue-7-fix',
        detached: false,
        scratch: false,
        madeByThisRun: true,
      },
    });
    const { targetBranch: dropped, ...bare } = run;
    expect(dropped === undefined || typeof dropped === 'string').toBe(true);
    const kept = startOf(sampleState({ slots: [sampleSlot({ run: bare })] }));
    expect(kept.slots[0]?.run?.targetBranch).toBe('issue-7-fix');
    const named = startOf(
      sampleState({ slots: [sampleSlot({ run: { ...bare, targetBranch: 'chosen' } })] }),
    );
    expect(named.slots[0]?.run?.targetBranch).toBe('chosen');
  });

  it('[ADHD-115] a run with no worktree, or with a worktree that has no branch, keeps no target branch (invalid)', () => {
    const { targetBranch: ignored, ...bare } = sampleRun({ worktree: null });
    expect(ignored === undefined || typeof ignored === 'string').toBe(true);
    const none = startOf(sampleState({ slots: [sampleSlot({ run: bare })] }));
    expect(none.slots[0]?.run?.targetBranch).toBeUndefined();
    const detached = startOf(
      sampleState({
        slots: [
          sampleSlot({
            run: {
              ...bare,
              worktree: {
                path: '/w',
                name: 'w',
                branch: null,
                detached: true,
                scratch: false,
                madeByThisRun: true,
              },
            },
          }),
        ],
      }),
    );
    expect(detached.slots[0]?.run?.targetBranch).toBeUndefined();
  });
});
