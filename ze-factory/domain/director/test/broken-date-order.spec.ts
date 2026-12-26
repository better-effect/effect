import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
import { SAMPLE_SWEEP_LOG, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { readTeamStop } from '../src/stop.ts';
import { stopRig } from './support/stop-rig.ts';

const EARLY = '2026-12-18T10:00:00Z';
const HALF_AFTER = '2026-12-18T10:00:00.500Z';
const LATE = '2026-12-18T11:00:00Z';
const BARE = 'STOP CONTRIBUTE';
const OWN = 'STOP CONTRIBUTE mbp';

function comment(id: number, createdAt: string, body: string): TrackerComment {
  return {
    id,
    url: `https://example.test/${String(id)}`,
    author: 'ann',
    createdAt,
    updatedAt: LATE,
    body,
    trusted: true,
  };
}

async function teamStopOf(comments: readonly TrackerComment[]): Promise<string | undefined> {
  const r = stopRig();
  for (const each of comments) r.tracker.addComment(SAMPLE_SWEEP_LOG, each);
  const read = await readTeamStop(r.ports, { now: SAMPLE_TIME })({});
  return read.kind === 'ok' ? read.value : panic(read);
}

describe('the team stop takes the oldest stop line of the sweep log', () => {
  it('[OFD-01] a stop line with a date that cannot be read is the oldest', async () => {
    const found = await teamStopOf([comment(1, EARLY, BARE), comment(2, 'broken', OWN)]);
    expect(found).toBe(OWN);
  });

  it('[OFD-02] dates with and without milliseconds order by time, not by text', async () => {
    const found = await teamStopOf([comment(1, HALF_AFTER, BARE), comment(2, EARLY, OWN)]);
    expect(found).toBe(OWN);
  });

  it('[OFD-03] [regression] of two dates in the GitHub form the earlier one is the oldest', async () => {
    const found = await teamStopOf([comment(1, LATE, BARE), comment(2, EARLY, OWN)]);
    expect(found).toBe(OWN);
  });
});
