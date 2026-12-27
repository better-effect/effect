import { describe, expect, it } from '@rstest/core';
import { OWN_HINT } from '@better-effect/tools-pick';
import type { Pick } from '@better-effect/tools-pick';
import type { ParsedMarker } from '@better-effect/zf-process-rules';
import {
  PEER_LIVE_MS,
  inShare,
  notePeers,
  peersOf,
  runnerOf,
  splitShare,
} from '../src/claim-share.ts';

const MAC = 'octo/mac';
const WIN = 'octo/win';
const NOW = 10 * PEER_LIVE_MS;
const NUMBERS = Object.freeze(Array.from({ length: 1000 }, (_, at) => at + 1));

function planLine(number: number, extra: Partial<Pick> = {}): Pick {
  const base = { number, state: 'plan', priority: 'priority:P2', pull: undefined };
  return { ...base, title: 't', hint: '', ...extra };
}

function claimOf(worker: string, editedAt: string): ParsedMarker {
  const at = '2026-12-18T09:00:00Z';
  return { kind: 'claim', stage: 'plan', worker, leaseUntil: at, id: 1, createdAt: at, editedAt };
}

function splitOf(lines: readonly Pick[], peers: ReadonlyMap<string, number>) {
  return splitShare(lines, { me: MAC, peers, now: NOW, wanted: [] });
}

describe('the share of a runner: unit tests generated from this BDD description: Given two runners that read one list, When each takes its share of the new plans, Then the shares do not overlap, miss no issue and are about equal (CSH-01), started work, own work, urgent work and wanted issues are never held back (CSH-02), the share needs a live peer (CSH-03), the peers come from the claim markers (CSH-04), and a broken time or worker name makes no peer of note (CSH-05)', () => {
  it('[CSH-01] two and three runners split the issues with no overlap and no gap (valid)', () => {
    const ofMac = NUMBERS.filter((issue) => inShare(issue, MAC, [WIN]));
    const ofWin = NUMBERS.filter((issue) => inShare(issue, WIN, [MAC]));
    expect([...ofMac, ...ofWin].toSorted((a, b) => a - b)).toStrictEqual([...NUMBERS]);
    expect(Math.abs(ofMac.length - ofWin.length)).toBeLessThan(120);
    const three = [MAC, WIN, 'octo/box'];
    const owners = NUMBERS.map(
      (issue) =>
        three.filter((me) =>
          inShare(
            issue,
            me,
            three.filter((other) => other !== me),
          ),
        ).length,
    );
    expect(new Set(owners)).toStrictEqual(new Set([1]));
  });

  it('[CSH-02] only a new plan of the other share waits, and the order stays (valid)', () => {
    const peers = new Map([[WIN, NOW]]);
    const foreign = NUMBERS.filter((issue) => !inShare(issue, MAC, [WIN])).slice(0, 6);
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = foreign;
    const kept = [
      planLine(a, { state: 'merge' }),
      planLine(b, { hint: OWN_HINT }),
      planLine(c, { priority: 'priority:P0' }),
      planLine(d, { pull: 9 }),
    ];
    const lines = [...kept, planLine(e), planLine(f)];
    expect(splitOf(lines, peers)).toStrictEqual({
      own: kept,
      later: [planLine(e), planLine(f)],
    });
    const wanted = splitShare(lines, { me: MAC, peers, now: NOW, wanted: [e] });
    expect(wanted.later).toStrictEqual([planLine(f)]);
  });

  it('[CSH-03] with no peer, or a peer that was last seen an hour ago, the whole list stays (valid, invalid)', () => {
    const lines = NUMBERS.slice(0, 20).map((issue) => planLine(issue));
    expect(splitOf(lines, new Map()).own).toBe(lines);
    expect(splitOf(lines, new Map([[MAC, NOW]])).own).toBe(lines);
    const old = new Map([[WIN, NOW - PEER_LIVE_MS]]);
    expect(peersOf({ me: MAC, peers: old, now: NOW })).toStrictEqual([]);
    expect(splitOf(lines, old).later).toStrictEqual([]);
  });

  it('[CSH-04] the newest edit of a claim marker is the last sign of its runner (valid)', () => {
    const peers = new Map<string, number>();
    notePeers(peers, [
      claimOf(`${WIN}/w-2`, '2026-12-18T09:40:00Z'),
      claimOf(`${WIN}/w-1`, '2026-12-18T09:10:00Z'),
      claimOf(`${MAC}/w-1`, '2026-12-18T09:20:00Z'),
    ]);
    expect([...peers]).toStrictEqual([
      [WIN, Date.parse('2026-12-18T09:40:00Z')],
      [MAC, Date.parse('2026-12-18T09:20:00Z')],
    ]);
  });

  it('[CSH-05] a marker with a broken time adds no peer, and a name with no slash is its own runner (exceptional)', () => {
    const peers = new Map<string, number>();
    notePeers(peers, [claimOf(`${WIN}/w-1`, 'soon')]);
    expect(peers.size).toBe(0);
    expect(['w1', '/w1', `${WIN}/w-1`].map((worker) => runnerOf(worker))).toStrictEqual([
      'w1',
      '/w1',
      WIN,
    ]);
  });
});
