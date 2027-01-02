import { describe, it, expect } from '@rstest/core';
import { droppedRunsOf } from '../src/dropped-runs.ts';
import { at, drops, pair, when } from './support/queue-world.ts';
const noId = (n: number, worker = 'w') =>
  pair(n, 'stopped', worker).map((c) => ({ ...c, body: c.body.split(' run=')[0] ?? '' }));
const check = (notes: ReturnType<typeof drops>) => droppedRunsOf(notes, at(5));
describe('consecutive dropped runs', () => {
  it('[QDR-01] orders by time and handles older worker-only claims', () => {
    for (const rows of [drops(5), drops(5).toReversed()])
      expect(check(rows)).toEqual({ count: 5, since: at(2.9), reason: 'blocked' });
    expect(check(noId(1))?.count).toBe(1);
  });
  it('[QDR-02] counts long runs', () => {
    const rows = pair(1).map((c, i) => (i === 1 ? when(4, 0.5, c.body) : c));
    expect(check(rows)?.count).toBe(1);
  });
  it('[QDR-03] productive releases reset the count', () => {
    for (const reason of ['handoff', 'waiting', 'done'])
      expect(check([...pair(1), ...pair(2, reason), ...pair(3)])?.count).toBe(1);
  });
  it('[QDR-04] trusted handoffs and verdicts reset the count', () => {
    for (const body of [
      'PLAN READY round=1 planner=a model=x',
      'RED READY round=1 worker=a model=x sha=b',
      'GREEN READY round=1 worker=a model=x sha=b',
      'VERIFIED sha=a files=b command="x" findings=0',
      'VERDICT: APPROVED',
      'VERDICT: CHANGES_REQUESTED',
      'MERGE WITHDRAWN: stale',
    ]) {
      const end = when(40, 1, body);
      expect(check([...drops(5), end])).toBeUndefined();
      expect(check([...drops(5), { ...end, trusted: false }])?.count).toBe(5);
    }
    expect(check([...drops(5), when(41, 1, 'hello')])?.count).toBe(5);
  });
  it('[QDR-05] excludes a run ending on or before the boundary', () => {
    const rows = pair(1);
    for (const c of rows.slice(-1))
      expect(droppedRunsOf(rows, Date.parse(c.createdAt))).toBeUndefined();
    expect(droppedRunsOf(rows, at(2))).toBeUndefined();
  });
  it('[QDR-06] ignores duplicates, expired, missing and untrusted releases', () => {
    const rows = pair(1);
    expect(
      check([
        ...rows,
        ...rows.slice(-1),
        ...pair(2, 'lease-expired'),
        ...pair(3).slice(-1),
        ...pair(4).map((c) => ({ ...c, trusted: false })),
      ])?.count,
    ).toBe(1);
    expect(check([...rows.slice(0, 1), ...pair(2).slice(-1)])).toBeUndefined();
  });
  it('[QDR-07] legacy releases match only their own worker', () => {
    expect(check([...noId(1, 'w').slice(0, 1), ...noId(2, 'x').slice(-1)])).toBeUndefined();
  });
});
