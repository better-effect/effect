import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import { continueOutcome } from '../src/continue-run.ts';
import { pausedAnswer } from '../src/paused-eligibility.ts';
import { gapUsage } from '@better-effect/zf-model';
import { traceText } from '@better-effect/zf-process-rules';
import { SAMPLE_RECORD } from '@better-effect/zf-process-rules/testkit';
import {
  BEAT_AT,
  LIVE_LEASE,
  OTHER_AGENT,
  OTHER_RUN,
  WORKER,
  claimBody,
  comment,
} from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  sampleRun,
  sampleSlot,
  sampleSnapshot,
  sampleState,
  sampleVendorPolicy,
} from '@better-effect/zf-testkit';

const ISSUE = 7;
const REF = 'claim/plan-review-7';
const OLD_RUN = `${SAMPLE_AGENT}@20261218T083000Z`;
const AT = '2026-12-18T08:30:00Z';
const PLAN_OF_OTHER = `PLAN READY round=1 planner=${OTHER_AGENT} model=gpt-6-luna`;
const PLAN_OF_SELF = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;

function pausedComments(plan: string) {
  const paused = traceText({
    worker: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    run: OLD_RUN,
    outcome: 'paused',
    offPath: 0,
    usage: gapUsage('no-telemetry', 'unknown'),
    record: SAMPLE_RECORD,
    steps: [],
    read: [],
    extra: [],
  });
  return [
    comment(400, '2026-12-18T08:00:00Z', plan),
    comment(
      500,
      AT,
      claimBody({
        stage: 'plan-review',
        run: OLD_RUN,
        leaseUntil: LIVE_LEASE,
        worker: SAMPLE_AGENT,
        step: 'review',
        head: 'abc123',
      }),
      'octo',
      BEAT_AT,
    ),
    comment(501, '2026-12-18T09:00:00Z', paused),
  ];
}

function snapshotOf(plan: string) {
  return sampleSnapshot({ issueComments: pausedComments(plan) });
}

function walkRig(plan: string) {
  return candidateRig({
    issues: [redIssue(ISSUE, ['stage:plan-review'])],
    comments: { [ISSUE]: pausedComments(plan) },
    refs: [REF],
    state: sampleState({ slots: [sampleSlot()] }),
  });
}

describe('paused eligibility: unit tests generated from this BDD description: Given a paused claim of the slot that continues in a state with an independence rule, When the walk of the candidates or the finish continues it, Then the eligibility check of the work model applies again, a review keeps its real independence level, and a slot that may not work the item any more is refused', () => {
  it('[ADPE-01] a review by another vendor than the plan author is a go with cross-vendor (valid)', () => {
    const answer = pausedAnswer(
      snapshotOf(PLAN_OF_OTHER),
      WORKER,
      'plan-review',
      sampleVendorPolicy(),
    );
    expect(answer).toStrictEqual({ kind: 'go', independence: 'cross-vendor' });
  });

  it('[ADPE-02] a slot that wrote the plan may not review it: refused with the reason (invalid)', () => {
    const answer = pausedAnswer(
      snapshotOf(PLAN_OF_SELF),
      WORKER,
      'plan-review',
      sampleVendorPolicy(),
    );
    expect(answer).toStrictEqual({ kind: 'refused', code: 'not-pickable', why: 'contributor' });
  });

  it('[ADPE-03] a review with no author model is unknown and refused (exceptional)', () => {
    const answer = pausedAnswer(sampleSnapshot(), WORKER, 'plan-review', sampleVendorPolicy());
    expect(answer).toMatchObject({ kind: 'refused' });
  });

  it('[ADPE-04] an author state has no independence level and is a go with null (valid)', () => {
    const answer = pausedAnswer(sampleSnapshot(), WORKER, 'red', sampleVendorPolicy());
    expect(answer).toStrictEqual({ kind: 'go', independence: null });
  });

  it('[ADPE-05] the walk continues a paused review with the real level in the claimed run (valid)', async () => {
    const r = walkRig(PLAN_OF_OTHER);
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    const claimed = result.kind === 'ok' ? result.value.claimed : [];
    expect(claimed).toHaveLength(1);
    expect(claimed[0]?.independence).toBe('cross-vendor');
    expect(claimed[0]?.continues).toMatchObject({ runId: OLD_RUN });
  });

  it('[ADPE-06] the walk does not continue a paused review that the slot may not do any more (invalid)', async () => {
    const r = walkRig(PLAN_OF_SELF);
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    expect(result.kind === 'ok' ? result.value.claimed : [1]).toHaveLength(0);
    expect(r.tracker.calls.map((call) => call.method)).not.toContain('postComment');
    expect(r.log.events.some((event) => event.event === 'line-skipped')).toBe(true);
  });

  it('[ADPE-07] [regression] the finish continuation gives the claimed run the real level (valid)', async () => {
    const r = walkRig(PLAN_OF_OTHER);
    const record = sampleSlot({
      run: sampleRun({ issue: ISSUE, state: 'plan-review', runId: OLD_RUN, claimRef: REF }),
    });
    const result = await continueOutcome(r.ports, {
      record,
      run: record.run ?? panic(new Error('no run')),
      state: 'plan-review',
      policy: sampleVendorPolicy(),
    })({});
    expect(
      result.kind === 'ok' && result.value.kind === 'continued'
        ? result.value.claimed.independence
        : 'failed',
    ).toBe('cross-vendor');
  });

  it('[ADPE-08] [regression] the finish continuation of a review that the slot may not do is refused and posts nothing (invalid)', async () => {
    const r = walkRig(PLAN_OF_SELF);
    const record = sampleSlot({
      run: sampleRun({ issue: ISSUE, state: 'plan-review', runId: OLD_RUN, claimRef: REF }),
    });
    const result = await continueOutcome(r.ports, {
      record,
      run: record.run ?? panic(new Error('no run')),
      state: 'plan-review',
      policy: sampleVendorPolicy(),
    })({});
    expect(result).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'refused',
        why: 'not eligible: contributor',
        held: 'paused-run',
        side: 'item',
      },
    });
    expect(r.tracker.calls.map((call) => call.method)).not.toContain('postComment');
  });

  it('[ADPE-09] [regression] the finish continuation of a run whose claim is gone is refused (exceptional)', async () => {
    const r = candidateRig({ issues: [redIssue(ISSUE, ['stage:plan-review'])], refs: [REF] });
    const record = sampleSlot({
      run: sampleRun({ issue: ISSUE, state: 'plan-review', runId: OTHER_RUN, claimRef: REF }),
    });
    const result = await continueOutcome(r.ports, {
      record,
      run: record.run ?? panic(new Error('no run')),
      state: 'plan-review',
      policy: sampleVendorPolicy(),
    })({});
    expect(result).toStrictEqual({
      kind: 'ok',
      value: { kind: 'refused', why: 'own claim not found', held: 'paused-run', side: 'item' },
    });
  });

  it('[ADPE-10] a paused run that may not continue skips with the code of the refusal, and an answer that cannot tell skips with unknown (valid, exceptional)', async () => {
    const refused = walkRig(PLAN_OF_SELF);
    const result = await claimForFreeSlots(refused.ports, {
      now: refused.clock.now(),
      exclude: [],
    })({});
    expect(result.kind === 'ok' && result.value.claimed).toStrictEqual([]);
    expect(
      refused.log.events.filter((e) => e.event === 'line-skipped').map((e) => e.detail),
    ).toStrictEqual([
      { issue: ISSUE, why: 'paused run not eligible: contributor', code: 'not-pickable' },
    ]);
    const unknown = pausedAnswer(sampleSnapshot(), WORKER, 'plan-review', sampleVendorPolicy());
    expect(unknown).toStrictEqual({
      kind: 'refused',
      code: 'unknown',
      why: 'no author model',
    });
  });

  const recordOf = () =>
    sampleSlot({
      run: sampleRun({ issue: ISSUE, state: 'plan-review', runId: OLD_RUN, claimRef: REF }),
    });

  const outcomeOf = async (r: ReturnType<typeof walkRig>) => {
    const record = recordOf();
    return continueOutcome(r.ports, {
      record,
      run: record.run ?? panic(new Error('no run')),
      state: 'plan-review',
      policy: sampleVendorPolicy(),
    })({});
  };

  it('[ADPE-11] a continuation refused for a slot that may not review the plan gives refused, held paused-run, side item (exceptional)', async () => {
    const result = await outcomeOf(walkRig(PLAN_OF_SELF));
    expect(result).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'refused',
        why: 'not eligible: contributor',
        held: 'paused-run',
        side: 'item',
      },
    });
  });

  it('[ADPE-12] a continuation whose read fails, and one whose claim is gone, give refused with the side that fits (exceptional)', async () => {
    const unread = walkRig(PLAN_OF_OTHER);
    unread.tracker.failNext('issue', 'permission-denied');
    expect(await outcomeOf(unread)).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'refused',
        why: 'the item cannot be read',
        held: 'paused-run',
        side: 'director',
      },
    });
    const gone = candidateRig({ issues: [redIssue(ISSUE, ['stage:plan-review'])], refs: [REF] });
    expect(await outcomeOf(gone)).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'refused',
        why: 'own claim not found',
        held: 'paused-run',
        side: 'item',
      },
    });
  });

  it('[ADPE-13] an accepted continuation gives continued with the new claim (valid)', async () => {
    const result = await outcomeOf(walkRig(PLAN_OF_OTHER));
    expect(result.kind === 'ok' ? result.value.kind : 'failed').toBe('continued');
    expect(
      result.kind === 'ok' && result.value.kind === 'continued'
        ? result.value.claimed.independence
        : 'none',
    ).toBe('cross-vendor');
  });
});
