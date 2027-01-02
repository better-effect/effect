import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { runIDOf } from '@better-effect/zf-model';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  sampleSnapshot,
} from '@better-effect/zf-testkit';
import { newestOf } from '@better-effect/zf-process-rules';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import { claimItem, takeOverExpired } from '../src/claim.ts';
import type { ClaimInput, ClaimPorts, ClaimResult } from '../src/claim-io.ts';
import { markersOf } from '../src/claim-io.ts';
import {
  claimBody,
  comment,
  EXPIRED_LEASE,
  LIVE_LEASE,
  OTHER_RUN,
  rig,
} from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';

const ISSUE = 7;
const REF = 'claim/red-7';
const SECOND_AGENT = 'octo/studio/studio-worker-1';
const SECOND_RUN = runIDOf(SECOND_AGENT, SAMPLE_TIME);
const EXPIRED = comment(
  500,
  '2026-12-18T08:30:00Z',
  claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: EXPIRED_LEASE }),
);

function inputOf(agentID: string, patch: Partial<ClaimInput> = {}): ClaimInput {
  return {
    slot: SAMPLE_SLOT,
    worker: { agentId: agentID, model: SAMPLE_MODEL, vendor: 'claude' },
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

function expiredMarker(): ClaimMarker {
  const marker = markersOf([EXPIRED])[0];
  return marker?.kind === 'claim' ? marker : panic(new Error('no claim marker'));
}

async function claim(ports: ClaimPorts, input: ClaimInput): Promise<ClaimResult> {
  const result = await claimItem(ports, input)({});
  return result.kind === 'ok' ? result.value : panic(new Error(result.kind));
}

async function takeOver(ports: ClaimPorts, agentID: string): Promise<ClaimResult> {
  const input = inputOf(agentID, { mode: 'takeover', seenClaimId: EXPIRED.id });
  await takeOverExpired(ports, { ...input, expired: expiredMarker() })({});
  return claim(ports, input);
}

interface Gate {
  readonly open: () => void;
  readonly opened: Promise<null>;
}

function gate(): Gate {
  const { promise, resolve } = Promise.withResolvers<null>();
  return {
    opened: promise,
    open: () => {
      resolve(null);
    },
  };
}

function gated<A, E>(make: () => Op<A, E>, wait: Gate | undefined, then?: Gate): Op<A, E> {
  return async (deps, ctx) => {
    await wait?.opened;
    const result = await make()(deps, ctx);
    then?.open();
    return result;
  };
}

function interleaved(r: Rig): { readonly first: ClaimPorts; readonly second: ClaimPorts } {
  const { tracker } = r;
  const created = gate();
  const secondReady = gate();
  const firstPosted = gate();
  const secondPosted = gate();
  let hasPosted = false;
  const isClaim = (body: string): boolean => body.startsWith('CLAIM ');
  const first: ClaimPorts['tracker'] = {
    ...tracker,
    createRef: (ref, sha) => gated(() => tracker.createRef(ref, sha), undefined, created),
    postComment: (n, body) =>
      isClaim(body)
        ? gated(() => tracker.postComment(n, body), secondReady, {
            ...firstPosted,
            open: () => {
              hasPosted = true;
              firstPosted.open();
            },
          })
        : tracker.postComment(n, body),
    comments: (n, since) =>
      gated(() => tracker.comments(n, since), hasPosted ? secondPosted : undefined),
  };
  const second: ClaimPorts['tracker'] = {
    ...tracker,
    deleteRef: (ref) => gated(() => tracker.deleteRef(ref), created),
    postComment: (n, body) => {
      if (!isClaim(body)) return tracker.postComment(n, body);
      secondReady.open();
      return gated(() => tracker.postComment(n, body), firstPosted, secondPosted);
    },
  };
  return {
    first: { ...r.ports, tracker: first },
    second: { ...rig().ports, tracker: second },
  };
}

function count(r: Rig, method: string): number {
  return r.tracker.calls.filter((call) => call.method === method).length;
}

describe('the read back after a claim', () => {
  it('[CNM-01] the ref exists and another run posted a newer claim: the claim is lost and its ref stays (invalid)', async () => {
    const r = rig();
    r.tracker.before('comments', () => undefined);
    r.tracker.before('comments', () => {
      const body = claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE });
      r.tracker.addComment(ISSUE, comment(1900, '2026-12-18T10:00:30Z', body));
    });
    expect(await claim(r.ports, inputOf(SAMPLE_AGENT))).toStrictEqual({
      kind: 'lost',
      runId: SAMPLE_RUN,
      why: 'another claim is newer after the read back',
    });
    expect(r.tracker.refs()).toStrictEqual([REF]);
    expect(count(r, 'deleteRef')).toBe(0);
  });

  it('[CNM-02] two machines take over one expired claim, the second deletes the ref of the first, and both post their marker before the read back: one is claimed and one is lost (exceptional)', async () => {
    const r = rig({ comments: { [ISSUE]: [EXPIRED] }, refs: [REF] });
    const machines = interleaved(r);
    const results = await Promise.all([
      takeOver(machines.first, SAMPLE_AGENT),
      takeOver(machines.second, SECOND_AGENT),
    ]);
    expect(results.map((each) => each.kind)).toStrictEqual(['lost', 'claimed']);
    expect(newestOf(markersOf(r.tracker.commentsOf(ISSUE)))?.run).toBe(SECOND_RUN);
    expect(r.tracker.refs()).toStrictEqual([REF]);
    expect(count(r, 'createRef')).toBe(2);
  });

  it('[CNM-03] [regression] an own newest marker and an own ref stay claimed with no second create (valid)', async () => {
    const r = rig({ comments: { [ISSUE]: [EXPIRED] }, refs: [REF] });
    expect((await takeOver(r.ports, SAMPLE_AGENT)).kind).toBe('claimed');
    expect(count(r, 'createRef')).toBe(1);
  });

  it('[CNM-04] [regression] a list that does not show the own marker yet leaves the claim as it is (exceptional)', async () => {
    const r = rig({ comments: { [ISSUE]: [EXPIRED] }, refs: [REF] });
    const stale: ClaimPorts['tracker'] = {
      ...r.ports.tracker,
      comments: () => async () => Promise.resolve({ kind: 'ok', value: [EXPIRED] }),
    };
    const input = inputOf(SAMPLE_AGENT, { mode: 'takeover', seenClaimId: EXPIRED.id });
    await r.tracker.deleteRef(REF)({});
    expect((await claim({ ...r.ports, tracker: stale }, input)).kind).toBe('claimed');
  });

  it('[CNM-05] [regression] a read back that fails leaves the claim as it is, and the beat decides later (exceptional)', async () => {
    const r = rig();
    r.tracker.before('comments', () => undefined);
    r.tracker.before('comments', () => {
      r.tracker.failNext('comments', 'permission-denied');
    });
    expect((await claim(r.ports, inputOf(SAMPLE_AGENT))).kind).toBe('claimed');
  });

  it('[CNM-06] a missing ref and stale lists leave ownership undecided: the claim stays, with no second create (exceptional)', async () => {
    const r = rig();
    r.tracker.before('claimRefs', async () => {
      await r.tracker.deleteRef(REF)({});
    });
    const stale: ClaimPorts['tracker'] = {
      ...r.ports.tracker,
      comments: () => async () => Promise.resolve({ kind: 'ok', value: [] }),
    };
    const result = await claim({ ...r.ports, tracker: stale }, inputOf(SAMPLE_AGENT));
    expect(result.kind).toBe('claimed');
    expect(count(r, 'createRef')).toBe(1);
  });
});
