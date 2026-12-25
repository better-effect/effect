import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { CandidatePorts } from '../src/candidates.ts';
import { OWNER_REPEAT_MS, ownerWaitsOf } from '../src/owner-waits.ts';
import type { OwnerWaitsInput } from '../src/owner-waits.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const MINUTE = 60_000;
const NOW = Date.parse('2026-12-24T10:30:00Z');
const WAITING = ['stage:green', 'wait:owner'];

type BoardIssue = OwnerWaitsInput['board']['issues'][number];

function issueOf(number: number, createdAt: string, labels: readonly string[]): BoardIssue {
  return { number, title: '', labels, createdAt, body: '', blockedBy: 0, blocking: 0 };
}

const ISSUES = [
  issueOf(1, '2026-12-24T09:00:00Z', WAITING),
  issueOf(2, '2026-12-23T10:30:00Z', WAITING),
  issueOf(3, '2026-12-20T10:30:00Z', ['stage:green']),
  issueOf(4, '2026-12-22T10:30:00Z', ['wait:owner']),
];
const ROOTS = [{ issue: 1, code: 'wait-owner' as const, holds: 5 }];

async function told(
  r: CandidateRig,
  ownerWaits: number | undefined,
  waits: readonly number[],
): Promise<readonly unknown[]> {
  const stall = {
    afterMinutes: 0,
    maxRuns: 0,
    ...(ownerWaits === undefined ? {} : { ownerWaits }),
  };
  const ports: CandidatePorts = { ...r.ports, stall };
  for (const wait of [0, ...waits]) {
    await r.clock.advance(wait);
    await run(claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] }));
  }
  return r.log.events.filter((each) => each.event === 'owner-waits').map((each) => each.detail);
}

function rigOf(labels: readonly string[]): CandidateRig {
  return candidateRig({ issues: [redIssue(30, labels)], numbers: [30] });
}

describe('issues that wait for the owner: unit tests generated from this BDD description: Given a board with issues that hold the label wait:owner, When the runner reads it, Then the list holds each such issue with its age in hours and the count of issues that it holds back, the largest first (OWW-01), it is cut at the number of the config and keeps the full count (OWW-02), a bad time gives 0 hours (OWW-03); one event tells the list, and it is told again only for another list or after one hour (OWW-04); with no key or no such issue nothing is told (OWW-05)', () => {
  it('[OWW-01] the issues are ordered by what they hold back and then by age (valid)', () => {
    expect(ownerWaitsOf({ board: { issues: ISSUES }, roots: ROOTS, now: NOW, shown: 9 })).toEqual({
      ownerCount: 3,
      owner: [
        { issue: 1, hours: 1, holds: 5 },
        { issue: 4, hours: 48, holds: 0 },
        { issue: 2, hours: 24, holds: 0 },
      ],
    });
  });

  it('[OWW-02] the list is cut and the count is not (valid)', () => {
    const cut = ownerWaitsOf({ board: { issues: ISSUES }, roots: ROOTS, now: NOW, shown: 1 });
    expect(cut.ownerCount).toBe(3);
    expect(cut.owner.map((each) => each.issue)).toStrictEqual([1]);
  });

  it('[OWW-03] a time that cannot be read and a time after now give 0 hours (exceptional)', () => {
    const issues = [issueOf(1, 'soon', WAITING), issueOf(2, '2027-01-01T00:00:00Z', WAITING)];
    const made = ownerWaitsOf({ board: { issues }, roots: [], now: NOW, shown: 9 });
    expect(made.owner.map((each) => each.hours)).toStrictEqual([0, 0]);
  });

  it('[OWW-04] the same list is told once an hour (valid)', async () => {
    const quiet = await told(rigOf(WAITING), 5, [5 * MINUTE, 5 * MINUTE]);
    expect(quiet).toMatchObject([{ ownerCount: 1, owner: [{ issue: 30, holds: 0 }] }]);
    expect(await told(rigOf(WAITING), 5, [OWNER_REPEAT_MS])).toHaveLength(2);
  });

  it('[OWW-05] no key, 0 and a board with no such issue tell nothing (invalid)', async () => {
    expect(await told(rigOf(WAITING), undefined, [])).toStrictEqual([]);
    expect(await told(rigOf(WAITING), 0, [])).toStrictEqual([]);
    expect(await told(rigOf(['stage:green']), 5, [])).toStrictEqual([]);
  });
});
