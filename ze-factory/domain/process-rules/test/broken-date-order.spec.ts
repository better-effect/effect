import { describe, expect, it } from '@rstest/core';
import type { TrackerComment } from '@better-effect/zf-model';
import { grantLinkOf } from '../src/grant-url.ts';
import { newestOf } from '../src/markers.ts';
import type { ClaimMarker } from '../src/markers.ts';
import { commentMarkersOf, newestDecisionOf } from '../src/route-facts.ts';
import { HEAD, MARKER_TEXTS, comment, itemOf, stampOf } from '../src/testkit/route-fixtures.ts';

const GRANT = `REVIEW GRANT stage=red-review reviewer=octo/mbp/w-1 head=${HEAD} by=octo/mbp/w-2`;
const PLAN = 'PLAN READY round=1 planner=octo/mbp/w-1';

function broken(id: number, body: string): TrackerComment {
  return { ...comment(id, body), createdAt: 'broken' };
}

function claim(id: number, createdAt: string): ClaimMarker {
  return {
    kind: 'claim',
    stage: 'red',
    worker: `octo/mbp/w-${String(id)}`,
    leaseUntil: stampOf(60),
    id,
    createdAt,
    editedAt: stampOf(1),
  };
}

describe('the process rules order comments and markers from old to new', () => {
  it('[OFP-01] a review grant with a date that cannot be read is not the newest grant', () => {
    const snapshot = itemOf({ issueComments: [comment(1, GRANT), broken(2, GRANT)] });
    const input = { stage: 'red-review', agentId: 'octo/mbp/w-1', head: HEAD };
    expect(grantLinkOf(snapshot, input)).toBe('https://example.test/c/1');
  });

  it('[OFP-02] [regression] comment markers and decisions count a date that cannot be read as the oldest', () => {
    const found = commentMarkersOf(MARKER_TEXTS, [
      comment(1, PLAN),
      broken(7, PLAN),
      broken(4, PLAN),
    ]);
    expect(found.map((marker) => marker.id)).toStrictEqual([4, 7, 1]);
    const decisions = [comment(1, 'ANSWER (owner, today): yes'), broken(2, 'QUESTION')];
    expect(newestDecisionOf(decisions)).toBe('ANSWER');
  });

  it('[OFP-03] [regression] a claim with a date that cannot be read is not the newest claim', () => {
    const readable = claim(1, stampOf(1));
    expect(newestOf([readable, claim(2, 'broken')])).toStrictEqual(readable);
  });
});
