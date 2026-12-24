import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { HeldItem, HeldItems } from '@better-effect/zf-ports';
import { SAMPLE_SLOT, sampleIssue, sampleSnapshot } from '@better-effect/zf-testkit';
import { readAfterPost } from '../src/claim-after.ts';
import { readFresh } from '../src/claim-start.ts';
import type { ClaimInput } from '../src/claim-io.ts';
import { LIVE_LEASE, WORKER, claimBody, comment, rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';

const ISSUE = 7;

function input(): ClaimInput {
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
  };
}

function graphed(r: Rig, fail: boolean): { readonly r: Rig; readonly queries: () => number } {
  let queries = 0;
  const heldItems =
    (numbers: readonly number[]): Op<HeldItems, TrackerError> =>
    async () => {
      queries += 1;
      if (fail) {
        const error = new TrackerError({
          message: 'down',
          class: 'outage',
          status: 502,
          write: false,
        });
        return Promise.resolve({ kind: 'failure' as const, error });
      }
      const items = new Map<number, HeldItem>();
      for (const n of numbers) {
        const issue = r.tracker.issueOf(n);
        if (issue !== undefined) items.set(n, { issue, comments: r.tracker.commentsOf(n) });
      }
      return Promise.resolve(ok(items));
    };
  const tracker = Object.assign(r.tracker, { heldItems });
  return { r: { ...r, ports: { ...r.ports, tracker } }, queries: () => queries };
}

function restReads(r: Rig): readonly string[] {
  return r.tracker.calls
    .map((call) => call.method)
    .filter((name) => name === 'issue' || name === 'comments');
}

describe('the claim reads through GraphQL: unit tests generated from this BDD description: Given a claim of an item and a tracker that reads an item with all its comments in one GraphQL query, When the claim reads the item after the ref create and after its own post, Then each read is one fresh query with no REST read of the issue or the comments, the assign write is left out when the item is assigned to the login already, and a failed query reads REST as before', () => {
  it('[FCG-01] the check after the create reads issue and comments in one query (valid)', async () => {
    const own = claimBody({ stage: 'red', run: 'run-x', leaseUntil: LIVE_LEASE });
    const { r, queries } = graphed(
      rig({ comments: { [ISSUE]: [comment(10, '2026-12-18T09:00:00Z', own)] } }),
      false,
    );
    const got = await readFresh(r.ports, input())({});
    const fresh = got.kind === 'ok' && got.value.ok ? got.value.value : undefined;
    expect(fresh?.issue.number).toBe(ISSUE);
    expect(fresh?.comments.map((each) => each.id)).toStrictEqual([10]);
    expect(queries()).toBe(1);
    expect(restReads(r)).toStrictEqual([]);
  });

  it('[FCG-06] an item that is assigned to the login, in any letter case, gets no assign write and counts as assigned (valid)', async () => {
    const { r } = graphed(rig(), false);
    const item = sampleIssue({ number: ISSUE, assignees: ['Octo'] });
    const got = await readAfterPost({ ...r.ports, login: 'octo' }, item)({});
    expect(got.kind === 'ok' && got.value.assigned).toBe(true);
    expect(r.tracker.calls.map((call) => call.method)).not.toContain('assign');
  });

  it('[FCG-05] an item of another assignee, or a port with no login, still gets the assign write (invalid)', async () => {
    const item = sampleIssue({ number: ISSUE, assignees: ['other'] });
    for (const login of ['octo', undefined]) {
      const { r } = graphed(rig(), false);
      await readAfterPost(login === undefined ? r.ports : { ...r.ports, login }, item)({});
      expect(r.tracker.calls.map((call) => call.method)).toContain('assign');
    }
  });

  it('[FCG-02] the read after the post takes its comments from the query too (valid)', async () => {
    const { r, queries } = graphed(rig(), false);
    const got = await readAfterPost(r.ports, sampleIssue({ number: ISSUE }))({});
    expect(got.kind === 'ok' && got.value.comments.ok).toBe(true);
    expect(queries()).toBe(1);
    expect(restReads(r)).toStrictEqual([]);
  });

  it('[FCG-03] a failed query reads the issue and the comments through REST (invalid)', async () => {
    const { r, queries } = graphed(rig(), true);
    const got = await readFresh(r.ports, input())({});
    expect(got.kind === 'ok' && got.value.ok).toBe(true);
    expect(queries()).toBe(1);
    expect(restReads(r).toSorted()).toStrictEqual(['comments', 'issue']);
  });

  it('[FCG-04] a failed query and a failed REST read leave the claim check unread (exceptional)', async () => {
    const { r } = graphed(rig(), true);
    for (let at = 0; at < 4; at += 1) r.tracker.failNext('comments', 'permission-denied');
    const got = await readFresh(r.ports, input())({});
    expect(got.kind === 'ok' && got.value.ok).toBe(false);
  });
});
