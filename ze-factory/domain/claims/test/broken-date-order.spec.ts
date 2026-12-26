import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import { sampleSnapshot } from '@better-effect/zf-testkit';
import { snapshotDetails } from '../src/candidate-snapshot.ts';
import { newestClaimOf } from '../src/claim-verdict.ts';

const EARLY = '2026-12-18T10:00:00Z';
const LATE = '2026-12-18T11:00:00Z';

function claim(id: number, createdAt: string): ClaimMarker {
  return {
    kind: 'claim',
    stage: 'red',
    worker: `octo/mbp/w-${String(id)}`,
    leaseUntil: LATE,
    id,
    createdAt,
    editedAt: LATE,
  };
}

function comment(id: number, createdAt: string, body: string): TrackerComment {
  return {
    id,
    url: `https://example.test/c/${String(id)}`,
    author: 'octo',
    createdAt,
    updatedAt: LATE,
    body,
    trusted: true,
  };
}

function row(createdAt: string, body: string) {
  return { createdAt, body, trusted: true, updatedAt: LATE };
}

async function commentsFrom(
  issueComments: readonly TrackerComment[],
  pullComments: readonly TrackerComment[],
) {
  const details = snapshotDetails(sampleSnapshot({ issueComments, pullComments }));
  const read = await details.comments(12, undefined)({});
  return read.kind === 'ok' ? read.value : panic(read);
}

describe('the claims order claim markers and comments from old to new', () => {
  it('[OFC-01] a claim with a date that cannot be read is not the newest claim', () => {
    const readable = claim(1, EARLY);
    expect(newestClaimOf([readable, claim(2, 'broken')], 'red')).toStrictEqual(readable);
  });

  it('[OFC-02] a comment with a date that cannot be read comes first in the snapshot comments', async () => {
    const found = await commentsFrom(
      [comment(1, EARLY, 'readable')],
      [comment(2, 'broken', 'unreadable')],
    );
    expect(found).toStrictEqual([row('broken', 'unreadable'), row(EARLY, 'readable')]);
  });

  it('[OFC-03] [regression] readable dates order by time, and one time by the lower id', async () => {
    const newest = claim(4, LATE);
    expect(newestClaimOf([newest, claim(9, EARLY), claim(3, LATE)], 'red')).toStrictEqual(newest);
    const found = await commentsFrom(
      [comment(4, LATE, 'third'), comment(9, EARLY, 'first')],
      [comment(3, LATE, 'second')],
    );
    expect(found).toStrictEqual([row(EARLY, 'first'), row(LATE, 'second'), row(LATE, 'third')]);
  });
});
