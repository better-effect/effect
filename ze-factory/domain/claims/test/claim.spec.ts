import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import { clearReleasedRef, claimItem, continuePaused, takeOverExpired } from '../src/claim.ts';
import {
  dependsOnLine,
  giveBackRef,
  markersOf,
  refAfterLoss,
  repairDependencyGap,
} from '../src/claim-io.ts';
import type { ClaimInput, ClaimResult } from '../src/claim-io.ts';
import type { PullSnapshot, TrackerComment, TrackerError } from '@better-effect/zf-model';
import { claimLine, newestOf } from '@better-effect/zf-process-rules';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import { isoOf, runIDOf } from '@better-effect/zf-model';
import {
  EXPIRED_LEASE,
  LIVE_LEASE,
  OTHER_AGENT,
  OTHER_RUN,
  WORKER,
  claimBody,
  comment,
  rig,
} from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_SHA,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  sampleIssue,
  sampleSnapshot,
} from '@better-effect/zf-testkit';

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
    mode: 'fresh',
    seenClaimId: undefined,
    independence: null,
    snapshot: sampleSnapshot(),
    ...patch,
  };
}

async function claim(r: Rig, patch: Partial<ClaimInput> = {}): Promise<ClaimResult> {
  const result = await claimItem(r.ports, input(patch))({});
  if (result.kind !== 'ok') return panic(new Error(`claimItem did not return: ${result.kind}`));
  return result.value;
}

function methods(r: Rig): readonly string[] {
  return r.tracker.calls.map((call) => call.method);
}

function claimMarkers(r: Rig): readonly ClaimMarker[] {
  return markersOf(r.tracker.commentsOf(ISSUE)).filter(
    (marker): marker is ClaimMarker => marker.kind === 'claim',
  );
}

function expiredClaim(): ClaimMarker {
  const marker = markersOf([
    comment(
      500,
      EXPIRED_AT,
      claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: EXPIRED_LEASE }),
    ),
  ])[0];
  if (marker?.kind !== 'claim') return panic(new Error('no claim marker'));
  return marker;
}

function withExpired(): Rig {
  return rig({
    comments: {
      [ISSUE]: [
        comment(
          500,
          EXPIRED_AT,
          claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: EXPIRED_LEASE }),
        ),
      ],
    },
    refs: [REF],
  });
}

describe('claim: unit tests generated from this BDD description: Given a free item and the ports of a slot, When claimItem, continuePaused, takeOverExpired or clearReleasedRef run, Then the writes come in the order of ze-factory/docs/runner/claims.md, the ref create is the lock, a lost race gives the ref back or leaves it, and an unclear write is verified before it is repeated', () => {
  it('[ADCL-01] the order is create, issue, comments, post, assign, read back, and the state holds the intent before the create', async () => {
    const r = rig();
    let atCreate = r.cell.get();
    r.tracker.before('createRef', () => {
      atCreate = r.cell.get();
    });
    const result = await claim(r);
    expect(result.kind).toBe('claimed');
    expect(methods(r).slice(0, 5)).toStrictEqual([
      'createRef',
      'issue',
      'comments',
      'postComment',
      'assign',
    ]);
    expect(methods(r).slice(5).toSorted()).toStrictEqual(['claimRefs', 'comments']);
    expect(atCreate.slots[0]?.run?.claimCommentId).toBeNull();
    expect(atCreate.slots[0]?.run?.claimRef).toBe(REF);
    expect(atCreate.slots[0]?.phase).toBe('free');
    expect(r.cell.get().slots[0]?.phase).toBe('claimed');
    expect(r.cell.get().slots[0]?.run?.claimCommentId).toBe(1000);
    expect(r.cell.get().counters.runs).toBe(1);
    expect(r.cell.get().slots[0]?.runsDone).toBe(1);
  });

  it('[ADCL-02] the marker equals claimLine with step claim-an-item and the head of the PR', async () => {
    const pull: PullSnapshot = {
      number: 70,
      title: 'p',
      url: 'u',
      body: '',
      draft: false,
      state: 'open',
      mergeable: 'MERGEABLE',
      mergeState: 'clean',
      branch: 'issue-7',
      headSha: 'd'.repeat(40),
      headRepository: 'octo/repo',
      trusted: true,
      checks: [],
      reviews: [],
      reviewComments: [],
    };
    const r = rig({ pulls: [pull] });
    const result = await claim(r, { pull: 70 });
    expect(result.kind).toBe('claimed');
    expect(r.tracker.commentsOf(ISSUE)[0]?.body).toBe(
      claimLine({
        stage: 'red',
        worker: SAMPLE_AGENT,
        model: SAMPLE_MODEL,
        leaseUntil: '2026-12-18T10:30:00Z',
        step: 'claim-an-item',
        head: 'd'.repeat(40),
        run: SAMPLE_RUN,
      }),
    );
    expect(methods(r)).toContain('pull');
  });

  it('[ADCL-03] the run id is agent@timestamp, the run folder holds it, and the lease has no milliseconds', async () => {
    const r = rig();
    const result = await claim(r);
    expect(runIDOf(SAMPLE_AGENT, SAMPLE_TIME)).toBe('octo/mbp/mbp-worker-1@20261218T100000Z');
    expect(result.kind === 'claimed' ? result.claimed.runId : '').toBe(SAMPLE_RUN);
    expect(r.files.runFiles()[`/fake/run/${SAMPLE_RUN}/run-id`]).toBe(`${SAMPLE_RUN}\n`);
    expect(r.files.runFiles()[`/fake/run/${SAMPLE_RUN}/ref-created`]).toBe('');
    expect(r.tracker.commentsOf(ISSUE)[0]?.body).toMatch(
      /lease-until=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ /u,
    );
    expect(r.cell.get().slots[0]?.run?.leaseUntil).toBe(LIVE_LEASE);
  });

  it('[ADCL-04] the read back finds the ref gone and the own marker newest: one more create', async () => {
    const r = rig();
    r.tracker.before('claimRefs', async () => {
      await r.tracker.deleteRef(REF)({});
    });
    const result = await claim(r);
    expect(result.kind).toBe('claimed');
    expect(methods(r).filter((name) => name === 'createRef')).toHaveLength(2);
    expect(r.tracker.refs()).toStrictEqual([REF]);
  });

  it('[ADCL-05] a takeover of an expired claim posts released lease-expired with the old run, deletes, creates, then claims', async () => {
    const r = withExpired();
    const expired = expiredClaim();
    const gone = await takeOverExpired(r.ports, { ...input({ mode: 'takeover' }), expired })({});
    expect(gone).toStrictEqual({ kind: 'ok', value: 'go' });
    const released = r.tracker.commentsOf(ISSUE)[1]?.body;
    expect(released).toBe(
      `RELEASED stage=red worker=${OTHER_AGENT} lease-until=none reason=lease-expired run=${OTHER_RUN}`,
    );
    const result = await claim(r, { mode: 'takeover', seenClaimId: 500 });
    expect(result.kind).toBe('claimed');
    expect(
      methods(r).filter((name) => ['postComment', 'deleteRef', 'createRef'].includes(name)),
    ).toStrictEqual(['postComment', 'deleteRef', 'createRef', 'postComment']);
    expect(newestOf(markersOf(r.tracker.commentsOf(ISSUE)))?.kind).toBe('claim');
  });

  it('[ADCL-05L] a rate limit on the released marker or on the ref delete of a takeover ends it as unknown with one send, for another run can take the item in the wait (exceptional)', async () => {
    for (const method of ['postComment', 'deleteRef'] as const) {
      const r = withExpired();
      r.tracker.failNext(method, 'rate-limited');
      const patch = { ...input({ mode: 'takeover' }), expired: expiredClaim() };
      expect(await takeOverExpired(r.ports, patch)({})).toStrictEqual({
        kind: 'ok',
        value: 'unknown',
      });
      expect(methods(r).filter((name) => name === method)).toHaveLength(1);
    }
  });

  it('[ADCL-06] an expired claim with no run writes run=none in the released marker', async () => {
    const r = rig({
      comments: {
        [ISSUE]: [
          comment(
            500,
            EXPIRED_AT,
            claimBody({ stage: 'red', run: undefined, leaseUntil: EXPIRED_LEASE }),
          ),
        ],
      },
      refs: [REF],
    });
    const marker = markersOf(r.tracker.commentsOf(ISSUE))[0];
    if (marker?.kind !== 'claim') return panic(new Error('no claim'));
    await takeOverExpired(r.ports, { ...input({ mode: 'takeover' }), expired: marker })({});
    expect(r.tracker.commentsOf(ISSUE)[1]?.body).toMatch(/ run=none$/u);
  });

  it('[ADCL-07] a released ref whose newest claim is unchanged is deleted, then a claim follows', async () => {
    const released = `RELEASED stage=red worker=${OTHER_AGENT} lease-until=none reason=done run=${OTHER_RUN}`;
    const r = rig({
      comments: {
        [ISSUE]: [
          comment(
            500,
            EXPIRED_AT,
            claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
          ),
          comment(501, '2026-12-18T08:40:00Z', released),
        ],
      },
      refs: [REF],
    });
    const cleared = await clearReleasedRef(r.ports, {
      issue: ISSUE,
      state: 'red',
      seenClaimId: 500,
    })({});
    expect(cleared).toStrictEqual({ kind: 'ok', value: 'go' });
    expect(r.tracker.refs()).toStrictEqual([]);
    const result = await claim(r, { mode: 'takeover', seenClaimId: 500 });
    expect(result.kind).toBe('claimed');
  });

  it('[ADCL-08] a released ref with a newer claim marker is not deleted', async () => {
    const r = rig({
      comments: {
        [ISSUE]: [
          comment(
            500,
            EXPIRED_AT,
            claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
          ),
          comment(
            600,
            '2026-12-18T09:50:00Z',
            claimBody({ stage: 'red', run: 'x@2', leaseUntil: LIVE_LEASE }),
          ),
        ],
      },
      refs: [REF],
    });
    const cleared = await clearReleasedRef(r.ports, {
      issue: ISSUE,
      state: 'red',
      seenClaimId: 500,
    })({});
    expect(cleared).toStrictEqual({ kind: 'ok', value: 'newer-claim' });
    expect(r.tracker.refs()).toStrictEqual([REF]);
  });

  it('[ADCL-09] continuePaused posts a new comment with the old step and head, and does not edit the old one', async () => {
    const old = comment(
      500,
      EXPIRED_AT,
      claimBody({
        stage: 'red',
        worker: SAMPLE_AGENT,
        run: `${SAMPLE_AGENT}@20261218T083000Z`,
        leaseUntil: LIVE_LEASE,
        step: 'write-tests',
        head: 'e'.repeat(40),
      }),
    );
    const r = rig({ comments: { [ISSUE]: [old] }, refs: [REF] });
    const marker = markersOf([old])[0];
    if (marker?.kind !== 'claim') return panic(new Error('no claim'));
    const result = await continuePaused(r.ports, { ...input(), old: marker })({});
    expect(result.kind === 'ok' ? result.value.kind : '').toBe('claimed');
    expect(methods(r)).not.toContain('createRef');
    expect(methods(r)).not.toContain('editComment');
    expect(r.tracker.commentsOf(ISSUE)[0]?.body).toBe(old.body);
    expect(r.tracker.commentsOf(ISSUE)).toHaveLength(2);
    expect(r.tracker.commentsOf(ISSUE)[1]?.body).toContain(
      `step=write-tests head=${'e'.repeat(40)} run=${SAMPLE_RUN}`,
    );
    const claimed =
      result.kind === 'ok' && result.value.kind === 'claimed' ? result.value.claimed : undefined;
    expect(claimed?.continues).toStrictEqual({
      runId: `${SAMPLE_AGENT}@20261218T083000Z`,
      step: 'write-tests',
      head: 'e'.repeat(40),
    });
  });

  it('[ADCL-54] a continuation after a restart starts at the paused count of the markers, and with no paused trace of the agent at 0 (valid, exceptional)', async () => {
    const old = comment(
      500,
      EXPIRED_AT,
      claimBody({
        stage: 'red',
        worker: SAMPLE_AGENT,
        run: `${SAMPLE_AGENT}@20261218T083000Z`,
        leaseUntil: LIVE_LEASE,
        step: 'write-tests',
        head: 'e'.repeat(40),
      }),
    );
    const traceOf = (id: number, outcome: string, worker = SAMPLE_AGENT) =>
      comment(
        id,
        EXPIRED_AT,
        `TRACE worker=${worker} model=m run=${SAMPLE_AGENT}@${String(id)} outcome=${outcome} off-path=0 tokens=1 cost=0\nread: x`,
      );
    const marker = markersOf([old])[0];
    if (marker?.kind !== 'claim') return panic(new Error('no claim'));
    const roundsOf = async (comments: readonly TrackerComment[]): Promise<number | undefined> => {
      const r = rig({ comments: { [ISSUE]: [old] }, refs: [REF] });
      const snapshot = sampleSnapshot({ issueComments: comments });
      await continuePaused(r.ports, { ...input({ snapshot }), old: marker })({});
      return r.cell.get().slots.find((slot) => slot.slot === SAMPLE_SLOT)?.run?.pausedRounds;
    };
    expect(await roundsOf([old, traceOf(501, 'paused'), traceOf(502, 'paused')])).toBe(2);
    expect(await roundsOf([old, traceOf(501, 'paused'), traceOf(502, 'failed')])).toBe(0);
    expect(await roundsOf([old])).toBe(0);
  });

  it('[ADCL-10] a refused create (422) is a rejected line: no delete, no marker, the slot has no run', async () => {
    const r = rig({ refs: [REF] });
    const result = await claim(r);
    expect(result).toStrictEqual({ kind: 'rejected', code: 'claim-ref', why: 'claim ref exists' });
    expect(methods(r)).not.toContain('deleteRef');
    expect(methods(r)).not.toContain('postComment');
    expect(r.cell.get().slots[0]?.run).toBeNull();
    expect(r.tracker.refs()).toStrictEqual([REF]);
  });

  it('[ADCL-11] the stage moved between the create and the check: the own ref goes, no marker', async () => {
    const r = rig();
    r.tracker.before('issue', async () => {
      await r.tracker.swapLabel(ISSUE, 'stage:red', 'stage:red-review')({});
    });
    const result = await claim(r);
    expect(result.kind).toBe('rejected');
    expect(r.tracker.refs()).toStrictEqual([]);
    expect(r.tracker.commentsOf(ISSUE)).toHaveLength(0);
  });

  it('[ADCL-12] a live claim of another state after the create gives the own ref back', async () => {
    const r = rig();
    r.tracker.before('comments', () => {
      r.tracker.addComment(
        ISSUE,
        comment(
          700,
          '2026-12-18T09:59:00Z',
          claimBody({ stage: 'plan', run: 'x@1', leaseUntil: LIVE_LEASE }),
        ),
      );
    });
    const result = await claim(r);
    expect(result.kind).toBe('rejected');
    expect(r.tracker.refs()).toStrictEqual([]);
    expect(claimMarkers(r)).toHaveLength(1);
  });

  it('[ADCL-13] a takeover with a newer claim marker of the same state leaves the ref and posts nothing', async () => {
    const r = withExpired();
    r.tracker.before('comments', () => {
      r.tracker.addComment(
        ISSUE,
        comment(
          800,
          '2026-12-18T09:59:00Z',
          claimBody({ stage: 'red', run: 'x@1', leaseUntil: LIVE_LEASE }),
        ),
      );
    });
    const result = await claim(r, { mode: 'takeover', seenClaimId: 500 });
    expect(result.kind).toBe('rejected');
    expect(r.tracker.refs()).toContain(REF);
    expect(methods(r)).not.toContain('postComment');
  });

  it('[ADCL-14] a takeover with a changed newest marker writes nothing', async () => {
    const r = withExpired();
    r.tracker.addComment(
      ISSUE,
      comment(
        801,
        '2026-12-18T09:59:00Z',
        claimBody({ stage: 'red', run: 'x@1', leaseUntil: LIVE_LEASE }),
      ),
    );
    const answer = await takeOverExpired(r.ports, {
      ...input({ mode: 'takeover' }),
      expired: expiredClaim(),
    })({});
    expect(answer).toStrictEqual({ kind: 'ok', value: 'other-took' });
    expect(methods(r)).not.toContain('postComment');
    expect(methods(r)).not.toContain('deleteRef');
  });

  it('[ADCL-15] a refused post (permission-denied) gives the own ref back', async () => {
    const r = rig();
    r.tracker.failNext('postComment', 'permission-denied');
    const result = await claim(r);
    expect(result.kind).toBe('rejected');
    expect(r.tracker.refs()).toStrictEqual([]);
    expect(r.cell.get().slots[0]?.run).toBeNull();
  });

  it('[ADCL-16] refAfterLoss deletes the ref for a holder of another state and keeps it for the same state', () => {
    expect(refAfterLoss('red', { stage: 'plan' })).toBe('delete-own');
    expect(refAfterLoss('red', { stage: 'red' })).toBe('keep');
    expect(refAfterLoss('red', undefined)).toBe('keep');
  });

  it('[ADCL-17] a post that timed out and landed is found by its run id: no second marker', async () => {
    const r = rig();
    r.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    const result = await claim(r);
    expect(result.kind).toBe('claimed');
    expect(claimMarkers(r)).toHaveLength(1);
    expect(methods(r).filter((name) => name === 'postComment')).toHaveLength(1);
    expect(result.kind === 'claimed' ? result.claimed.claimCommentId : 0).toBe(1000);
  });

  it('[ADCL-18] a post that timed out and did not land is posted once more', async () => {
    const r = rig();
    r.tracker.failNext('postComment', 'ambiguous-write', { applied: false });
    const result = await claim(r);
    expect(result.kind).toBe('claimed');
    expect(claimMarkers(r)).toHaveLength(1);
    expect(methods(r).filter((name) => name === 'postComment')).toHaveLength(2);
  });

  it('[ADCL-19] a verify read that fails past its budget leaves a pending claim and the ref', async () => {
    const r = rig();
    r.tracker.failNext('postComment', 'ambiguous-write', { applied: false });
    r.tracker.before('postComment', () => {
      r.tracker.failNext('comments', 'permission-denied');
    });
    const result = await claim(r);
    expect(result.kind).toBe('pending');
    expect(r.tracker.refs()).toStrictEqual([REF]);
    expect(r.cell.get().slots[0]?.run?.claimCommentId).toBeNull();
    expect(r.cell.get().slots[0]?.run?.claimRef).toBe(REF);
  });

  it('[ADCL-20] a create that timed out and then exists is pending with the ref-created file, no delete, and the event ambiguous-create', async () => {
    const r = rig();
    r.tracker.failNext('createRef', 'ambiguous-write', { applied: true });
    const result = await claim(r);
    expect(result.kind).toBe('pending');
    expect(methods(r)).not.toContain('deleteRef');
    expect(r.tracker.refs()).toStrictEqual([REF]);
    expect(r.log.events.map((event) => event.event)).toContain('ambiguous-create');
    const run = r.cell.get().slots[0]?.run;
    expect(run?.claimCommentId).toBeNull();
    const dir = run?.runDir ?? '';
    expect(await r.files.runs.exists(dir, 'ref-created')({})).toStrictEqual({
      kind: 'ok',
      value: true,
    });
  });

  it('[ADCL-21] a create that timed out and did not land is created again', async () => {
    const r = rig();
    r.tracker.failNext('createRef', 'ambiguous-write', { applied: false });
    const result = await claim(r);
    expect(result.kind).toBe('claimed');
    expect(methods(r).filter((name) => name === 'createRef')).toHaveLength(2);
  });

  it('[ADCL-22] two takeovers of one expired claim: the second create answers exists and takes the next line', async () => {
    const r = withExpired();
    await clearReleasedRef(r.ports, { issue: ISSUE, state: 'red', seenClaimId: 500 })({});
    r.tracker.before('createRef', async () => {
      await r.tracker.createRef(REF, SAMPLE_SHA)({});
    });
    const result = await claim(r, { mode: 'takeover', seenClaimId: 500 });
    expect(result).toStrictEqual({ kind: 'rejected', code: 'claim-ref', why: 'claim ref exists' });
    expect(methods(r).filter((name) => name === 'deleteRef')).toHaveLength(1);
  });

  it('[ADCL-23] the read back create answers exists and another claim is newest: the claim is lost', async () => {
    const r = rig();
    r.tracker.before('claimRefs', async () => {
      await r.tracker.deleteRef(REF)({});
      r.tracker.addComment(
        ISSUE,
        comment(
          900,
          '2026-12-18T10:00:30Z',
          claimBody({ stage: 'red', run: 'x@1', leaseUntil: LIVE_LEASE }),
        ),
      );
    });
    r.tracker.before('createRef', () => undefined);
    r.tracker.before('createRef', async () => {
      await r.tracker.createRef(REF, SAMPLE_SHA)({});
    });
    const result = await claim(r);
    expect(result.kind).toBe('lost');
    expect(result.kind === 'lost' ? result.runId : '').toBe(SAMPLE_RUN);
  });

  it('[ADCL-24] the same race with our marker still newest is claimed', async () => {
    const r = rig();
    r.tracker.before('claimRefs', async () => {
      await r.tracker.deleteRef(REF)({});
    });
    r.tracker.before('createRef', () => undefined);
    r.tracker.before('createRef', async () => {
      await r.tracker.createRef(REF, SAMPLE_SHA)({});
    });
    const result = await claim(r);
    expect(result.kind).toBe('claimed');
    expect(methods(r).filter((name) => name === 'createRef')).toHaveLength(3);
  });

  it('[ADCL-25] a failed assign is an event only and the claim stands', async () => {
    const r = rig();
    r.tracker.failNext('assign', 'permission-denied');
    const result = await claim(r);
    expect(result.kind).toBe('claimed');
    expect(r.log.events.map((event) => event.event)).toContain('assign-failed');
  });
});

describe('claim that is refused or unclear', () => {
  it('[ADCL-26] no sha of main is a rejected line with no write on the tracker', async () => {
    const r = rig({ remote: {} });
    const result = await claim(r);
    expect(result).toStrictEqual({ kind: 'rejected', code: 'unknown', why: 'no sha of main' });
    expect(methods(r)).toHaveLength(0);
  });

  it('[ADCL-27] a failed check read gives the own ref back', async () => {
    const r = rig();
    r.tracker.before('issue', () => {
      r.tracker.failNext('issue', 'permission-denied');
    });
    const result = await claim(r);
    expect(result.kind).toBe('rejected');
    expect(r.tracker.refs()).toStrictEqual([]);
  });

  it('[ADCL-28L] a first ref create names the comment that follows, the read back does not, and a refused create posts and deletes nothing (valid, exceptional)', async () => {
    const r = rig();
    r.tracker.before('claimRefs', async () => {
      await r.tracker.deleteRef(REF)({});
    });
    expect((await claim(r)).kind).toBe('claimed');
    const creates = r.tracker.calls.filter((call) => call.method === 'createRef');
    expect(creates.map((call) => call.args[2])).toStrictEqual([1, undefined]);
    const full = rig();
    for (let each = 0; each < full.ports.retry['rate-limited']; each += 1) {
      full.tracker.failNext('createRef', 'rate-limited');
    }
    expect((await claim(full)).kind).toBe('rejected');
    expect(methods(full)).not.toContain('postComment');
    expect(methods(full)).not.toContain('deleteRef');
  });

  it('[ADCL-28] a ref that cannot be given back leaves a pending claim', async () => {
    const r = rig();
    r.tracker.failNext('postComment', 'permission-denied');
    r.tracker.before('postComment', () => {
      r.tracker.failNext('deleteRef', 'permission-denied');
    });
    const result = await claim(r);
    expect(result.kind).toBe('pending');
    expect(r.tracker.refs()).toStrictEqual([REF]);
  });

  it('[ADCL-29] giveBackRef answers deleted, gone and failed', async () => {
    const r = rig({ refs: [REF] });
    expect(await giveBackRef(r.ports, REF)({})).toStrictEqual({ kind: 'ok', value: 'deleted' });
    expect(await giveBackRef(r.ports, REF)({})).toStrictEqual({ kind: 'ok', value: 'gone' });
    r.tracker.failNext('deleteRef', 'permission-denied');
    expect(await giveBackRef(r.ports, REF)({})).toStrictEqual({ kind: 'ok', value: 'failed' });
  });

  it('[ADCL-29L] giveBackRef sends a delete that met a rate limit no second time, and one that met an outage again (exceptional, valid)', async () => {
    const r = rig({ refs: [REF] });
    r.tracker.failNext('deleteRef', 'rate-limited');
    expect(await giveBackRef(r.ports, REF)({})).toStrictEqual({ kind: 'ok', value: 'failed' });
    expect(methods(r)).toStrictEqual(['deleteRef']);
    r.tracker.failNext('deleteRef', 'outage');
    expect(await giveBackRef(r.ports, REF)({})).toStrictEqual({ kind: 'ok', value: 'deleted' });
  });

  it('[ADCL-30] a Depends on line names issues, and a gap with an open issue adds one dependency', async () => {
    expect(dependsOnLine('Text\nDepends on #9 and #11\nmore #3')).toStrictEqual([9, 11]);
    const r = rig({
      issues: [
        sampleIssue({ number: 7, labels: ['stage:red'] }),
        sampleIssue({ number: 9, labels: [] }),
        sampleIssue({ number: 11, state: 'closed' }),
      ],
    });
    const done = await repairDependencyGap(r.ports, ISSUE, 'Depends on #9, #11', [])({});
    expect(done).toStrictEqual({ kind: 'ok', value: 'added' });
    expect(r.tracker.dependenciesOf(ISSUE)).toStrictEqual([9]);
    const again = await repairDependencyGap(r.ports, ISSUE, 'Depends on #9', [
      { number: 9, open: true, labels: [] },
    ])({});
    expect(again).toStrictEqual({ kind: 'ok', value: 'none' });
  });

  it('[ADCL-31] a failed issue read in the dependency repair is unknown', async () => {
    const r = rig();
    r.tracker.failNext('issue', 'permission-denied');
    const answer = await repairDependencyGap(r.ports, ISSUE, 'Depends on #9', [])({});
    expect(answer).toStrictEqual({ kind: 'ok', value: 'unknown' });
    expect(methods(r)).not.toContain('addDependency');
  });

  it('[ADCL-32] a claim that the check after the create refuses carries live-claim when another run holds the item and stage-moved when the label is gone, and a refused post or a read that fails carries unknown, with the text of today (valid, invalid, exceptional)', async () => {
    const moved = rig();
    moved.tracker.before('issue', async () => {
      await moved.tracker.swapLabel(ISSUE, 'stage:red', 'stage:red-review')({});
    });
    expect(await claim(moved)).toStrictEqual({
      kind: 'rejected',
      code: 'stage-moved',
      why: 'the item changed after the create',
    });
    const held = rig();
    held.tracker.before('comments', () => {
      held.tracker.addComment(
        ISSUE,
        comment(
          700,
          '2026-12-18T09:59:00Z',
          claimBody({ stage: 'plan', run: 'x@1', leaseUntil: LIVE_LEASE }),
        ),
      );
    });
    expect(await claim(held)).toStrictEqual({
      kind: 'rejected',
      code: 'live-claim',
      why: 'the item changed after the create',
    });
    const newer = rig();
    newer.tracker.before('comments', () => {
      newer.tracker.addComment(
        ISSUE,
        comment(
          800,
          '2026-12-18T09:59:00Z',
          claimBody({ stage: 'red', run: 'x@1', leaseUntil: LIVE_LEASE }),
        ),
      );
    });
    expect(await claim(newer, { mode: 'takeover', seenClaimId: 500 })).toStrictEqual({
      kind: 'rejected',
      code: 'live-claim',
      why: 'a newer claim took over',
    });
    const refused = rig();
    refused.tracker.failNext('postComment', 'permission-denied');
    expect(await claim(refused)).toStrictEqual({
      kind: 'rejected',
      code: 'unknown',
      why: 'the claim marker was refused',
    });
  });

  it('[ADCL-33] a paused continue that the check refuses carries stage-moved when the stage label is gone and live-claim when another claim holds the item, both with the text a newer claim took over (valid, invalid)', async () => {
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
    const marker = markersOf([old])[0];
    if (marker?.kind !== 'claim') return panic(new Error('no claim'));
    const moved = rig({ comments: { [ISSUE]: [old] }, refs: [REF] });
    moved.tracker.before('issue', async () => {
      await moved.tracker.swapLabel(ISSUE, 'stage:red', 'stage:red-review')({});
    });
    const gone = await continuePaused(moved.ports, { ...input(), old: marker })({});
    expect(gone.kind === 'ok' && gone.value).toStrictEqual({
      kind: 'rejected',
      code: 'stage-moved',
      why: 'a newer claim took over',
    });
    const held = rig({ comments: { [ISSUE]: [old] }, refs: [REF] });
    held.tracker.before('comments', () => {
      held.tracker.addComment(
        ISSUE,
        comment(
          900,
          '2026-12-18T09:59:00Z',
          claimBody({ stage: 'red', run: 'x@1', leaseUntil: LIVE_LEASE }),
        ),
      );
    });
    const taken = await continuePaused(held.ports, { ...input(), old: marker })({});
    expect(taken.kind === 'ok' && taken.value).toStrictEqual({
      kind: 'rejected',
      code: 'live-claim',
      why: 'a newer claim took over',
    });
  });

  it('[ADCL-34] a ref create that is refused for another reason than exists is a failed write with the code unknown, and exists stays claim-ref (valid, invalid)', async () => {
    const refused = rig();
    refused.tracker.failNext('createRef', 'permission-denied');
    expect(await claim(refused)).toStrictEqual({
      kind: 'rejected',
      code: 'unknown',
      why: 'claim ref failed',
    });
    const exists = rig({ refs: [REF] });
    expect(await claim(exists)).toStrictEqual({
      kind: 'rejected',
      code: 'claim-ref',
      why: 'claim ref exists',
    });
  });

  it('[ADCL-35] the intent run holds a fresh timing: the step claim-an-item at the clock, no round, no wait (valid)', async () => {
    const r = rig();
    const result = await claim(r);
    expect(result.kind).toBe('claimed');
    expect(r.cell.get().slots[0]?.run?.timing).toStrictEqual({
      stageSince: null,
      round: null,
      roundSentAt: null,
      agentMs: 0,
      gatesMs: 0,
      heavyWaitMs: 0,
      refusedGate: null,
      steps: [{ step: 'claim-an-item', at: isoOf(r.clock.now()) }],
    });
  });

  it('[ADCL-36] a claim that is rejected leaves no run and so no timing (invalid)', async () => {
    const r = rig({ refs: [REF] });
    const result = await claim(r);
    expect(result.kind).not.toBe('claimed');
    expect(r.cell.get().slots[0]?.run).toBeNull();
  });

  it('[ADCL-37] a claim whose run id carries the start of the tick stamps the run record and the first step at the clock of the claim (valid)', async () => {
    const tick = SAMPLE_TIME - 47_000;
    const r = rig();
    const result = await claim(r, { runId: runIDOf(SAMPLE_AGENT, tick) });
    expect(result.kind).toBe('claimed');
    const run = r.cell.get().slots[0]?.run;
    expect(run?.runId).toBe(runIDOf(SAMPLE_AGENT, tick));
    expect(run?.phaseAt).toBe(isoOf(SAMPLE_TIME));
    expect(run?.timing?.steps).toStrictEqual([{ step: 'claim-an-item', at: isoOf(SAMPLE_TIME) }]);
  });

  it('[ADCL-52] the own claim marker that reads back as untrusted abandons the claim, deletes the own comment, gives the ref back and writes own-marker-untrusted once for the claim (exceptional)', async () => {
    const r = rig();
    const tracker = {
      ...r.ports.tracker,
      comments: (issue: number) =>
        op<{ errors: TrackerError }>('untrusted-comments')(async (ctx) => {
          const read = await ctx.use(r.tracker.comments(issue));
          return read.map((each) => ({ ...each, trusted: false }));
        }),
    };
    const result = await claimItem({ ...r.ports, tracker }, input())({});
    expect(result.kind === 'ok' ? result.value : undefined).toStrictEqual({
      kind: 'own-untrusted',
      why: 'the login of this runner reads as untrusted: add it to trustedLogins',
    });
    expect(r.tracker.refs()).toStrictEqual([]);
    expect(r.tracker.commentsOf(ISSUE)).toStrictEqual([]);
    expect(r.cell.get().slots[0]?.run).toBeNull();
    expect(r.log.events.filter((each) => each.event === 'own-marker-untrusted')).toHaveLength(1);
  });

  it('[ADCL-53] a takeover whose ref delete fails after the released marker answers unknown, and the next pass clears the released ref (exceptional)', async () => {
    const r = withExpired();
    r.tracker.failNext('deleteRef', 'permission-denied');
    const first = await takeOverExpired(r.ports, {
      ...input({ mode: 'takeover' }),
      expired: expiredClaim(),
    })({});
    expect(first).toStrictEqual({ kind: 'ok', value: 'unknown' });
    expect(r.tracker.refs()).toStrictEqual([REF]);
    expect(markersOf(r.tracker.commentsOf(ISSUE)).map((marker) => marker.kind)).toStrictEqual([
      'claim',
      'released',
    ]);
    const next = await clearReleasedRef(r.ports, { issue: ISSUE, state: 'red', seenClaimId: 500 })(
      {},
    );
    expect(next).toStrictEqual({ kind: 'ok', value: 'go' });
    expect(r.tracker.refs()).toStrictEqual([]);
  });

  it('[ADCL-55] a wait:owner label that arrives between the snapshot and the create gives the own ref back and posts no marker (exceptional)', async () => {
    const r = rig();
    r.tracker.before('issue', async () => {
      await r.tracker.addLabel(ISSUE, 'wait:owner')({});
    });
    expect(await claim(r)).toStrictEqual({
      kind: 'rejected',
      code: 'wait-owner',
      why: 'waits for the owner',
    });
    expect(r.tracker.refs()).toStrictEqual([]);
    expect(r.tracker.commentsOf(ISSUE)).toHaveLength(0);
    expect(r.cell.get().slots[0]?.run).toBeNull();
  });

  it('[ADCL-56] a paused run is not continued when the label wait:owner arrives, and the ref of the old claim stays (exceptional)', async () => {
    const run = `${SAMPLE_AGENT}@20261218T083000Z`;
    const body = claimBody({ stage: 'red', worker: SAMPLE_AGENT, run, leaseUntil: LIVE_LEASE });
    const old = comment(500, EXPIRED_AT, body);
    const marker = markersOf([old])[0];
    if (marker?.kind !== 'claim') return panic(new Error('no claim'));
    const r = rig({ comments: { [ISSUE]: [old] }, refs: [REF] });
    r.tracker.before('issue', async () => {
      await r.tracker.addLabel(ISSUE, 'wait:owner')({});
    });
    const result = await continuePaused(r.ports, { ...input(), old: marker })({});
    expect(result.kind === 'ok' && result.value).toStrictEqual({
      kind: 'rejected',
      code: 'wait-owner',
      why: 'waits for the owner',
    });
    expect(r.tracker.refs()).toStrictEqual([REF]);
  });
});
