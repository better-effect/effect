import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { claimForFreeSlots } from '../agent-director/src/candidates.ts';
import { claimItem, continuePaused, takeOverExpired } from '../agent-director/src/claim.ts';
import type { ClaimInput } from '../agent-director/src/claim.ts';
import { markersOf } from '../agent-director/src/claim-io.ts';
import { recoverAll } from '../agent-director/src/recover.ts';
import type { RecoverPorts } from '../agent-director/src/recover.ts';
import {
  EXPIRED_LEASE,
  LIVE_LEASE,
  OTHER_RUN,
  WORKER,
  claimBody,
  comment,
  rig,
} from './support/agent-director/claim-rig.ts';
import { candidateRig } from './support/agent-director/candidate-rig.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleSnapshot,
  sampleState,
} from './support/agent-director/fixtures.ts';

const ISSUE = 7;
const REF = 'claim/red-7';
const EXPIRED_AT = '2026-12-18T08:30:00Z';

function input(patch: Partial<ClaimInput> = {}): ClaimInput {
  return {
    slot: SAMPLE_SLOT,
    worker: WORKER,
    issue: ISSUE,
    state: 'red',
    pull: undefined,
    mode: 'takeover',
    seenClaimId: undefined,
    independence: null,
    snapshot: sampleSnapshot(),
    ...patch,
  };
}

function expiredBody(): string {
  return claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: EXPIRED_LEASE });
}

describe('claims: unit tests generated from this BDD description: Given a paused run that continues, an expired claim whose ref is gone, a released post that was lost, or a claim ref create that was unclear, When the claim code runs, Then the paused rounds are carried over, the released marker is posted exactly once, and the unclear ref is left to the recover pass with the ref-created file', () => {
  it('[CLM-01] M3: the new run of a continued paused run keeps the paused rounds of the old run', async () => {
    const old = comment(
      500,
      EXPIRED_AT,
      claimBody({
        stage: 'red',
        worker: SAMPLE_AGENT,
        run: `${SAMPLE_AGENT}@20261218T083000Z`,
        leaseUntil: LIVE_LEASE,
      }),
    );
    const state = sampleState({
      slots: [sampleSlot({ run: sampleRun({ issue: ISSUE, state: 'red', pausedRounds: 2 }) })],
    });
    const r = rig({ comments: { [ISSUE]: [old] }, refs: [REF], state });
    const marker = markersOf([old])[0];
    if (marker?.kind !== 'claim') return panic(new Error('no claim'));
    const result = await continuePaused(r.ports, { ...input({ mode: 'fresh' }), old: marker })({});
    expect(result.kind === 'ok' ? result.value.kind : '').toBe('claimed');
    expect(r.cell.get().slots[0]?.run?.pausedRounds).toBe(2);
  });

  it('[CLM-02] M3: a continued run with no old run record starts at zero paused rounds', async () => {
    const old = comment(
      500,
      EXPIRED_AT,
      claimBody({
        stage: 'red',
        worker: SAMPLE_AGENT,
        run: `${SAMPLE_AGENT}@20261218T083000Z`,
        leaseUntil: LIVE_LEASE,
      }),
    );
    const r = rig({ comments: { [ISSUE]: [old] }, refs: [REF] });
    const marker = markersOf([old])[0];
    if (marker?.kind !== 'claim') return panic(new Error('no claim'));
    await continuePaused(r.ports, { ...input({ mode: 'fresh' }), old: marker })({});
    expect(r.cell.get().slots[0]?.run?.pausedRounds).toBe(0);
  });

  it('[CLM-03] m1: an expired claim whose ref is already gone still posts released lease-expired before the claim', async () => {
    const r = candidateRig({
      comments: { [ISSUE]: [comment(500, EXPIRED_AT, expiredBody())] },
      refs: [],
    });
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    expect(result.kind === 'ok' ? result.value.claimed : []).toHaveLength(1);
    const bodies = r.tracker.commentsOf(ISSUE).map((each) => each.body);
    expect(bodies[1]).toContain('reason=lease-expired');
    expect(bodies[1]).toContain(`run=${OTHER_RUN}`);
  });

  it('[CLM-04] m2: a takeover post that timed out and landed is not posted a second time', async () => {
    const r = rig({
      comments: { [ISSUE]: [comment(500, EXPIRED_AT, expiredBody())] },
      refs: [REF],
    });
    const expired = markersOf(r.tracker.commentsOf(ISSUE))[0];
    if (expired?.kind !== 'claim') return panic(new Error('no claim'));
    r.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    const taken = await takeOverExpired(r.ports, { ...input(), expired })({});
    expect(taken).toStrictEqual({ kind: 'ok', value: 'go' });
    const released = r.tracker
      .commentsOf(ISSUE)
      .filter((each) => each.body.startsWith('RELEASED '));
    expect(released).toHaveLength(1);
  });

  it('[CLM-05] m2: a takeover post that timed out and did not land is posted once more', async () => {
    const r = rig({
      comments: { [ISSUE]: [comment(500, EXPIRED_AT, expiredBody())] },
      refs: [REF],
    });
    const expired = markersOf(r.tracker.commentsOf(ISSUE))[0];
    if (expired?.kind !== 'claim') return panic(new Error('no claim'));
    r.tracker.failNext('postComment', 'ambiguous-write', { applied: false });
    await takeOverExpired(r.ports, { ...input(), expired })({});
    const released = r.tracker
      .commentsOf(ISSUE)
      .filter((each) => each.body.startsWith('RELEASED '));
    expect(released).toHaveLength(1);
  });

  it('[CLM-06] m3: a run left pending after an unclear create is resolved by recover: the own ref goes and the slot is free', async () => {
    const r = rig();
    r.tracker.failNext('createRef', 'ambiguous-write', { applied: true });
    const claimed = await claimItem(r.ports, input({ mode: 'fresh' }))({});
    expect(claimed.kind === 'ok' ? claimed.value.kind : '').toBe('pending');
    expect(r.tracker.refs()).toStrictEqual([REF]);
    const ports: RecoverPorts = {
      ...r.ports,
      herdr: r.herdr,
      breakerMs: 1_800_000,
      clear: () => async () => Promise.resolve({ kind: 'ok', value: undefined }),
      onContinue: () => undefined,
    };
    const actions = await recoverAll(ports, { now: r.clock.now() })({});
    expect(actions.kind === 'ok' ? actions.value.map((action) => action.kind) : []).toStrictEqual([
      'drop',
    ]);
    expect(r.tracker.refs()).toStrictEqual([]);
    expect(r.cell.get().slots[0]?.run).toBeNull();
  });
});
