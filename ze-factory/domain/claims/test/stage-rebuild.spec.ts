import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { PickError } from '@better-effect/tools-pick';
import type { Board, BoardPull, IssueSnapshot, PullSnapshot } from '@better-effect/zf-model';
import { SAMPLE_SHA, sampleIssue } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import {
  STAGE_REBUILD_CAP,
  rebuildStageViews,
  stageDriftOf,
  stageKeysOf,
} from '../src/stage-rebuild.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig, CandidateSeed } from '../src/testkit/candidate-rig.ts';

function pullSnapshot(number: number, issue: number): PullSnapshot {
  return {
    number,
    title: `pull ${String(number)}`,
    url: `https://github.com/octo/repo/pull/${String(number)}`,
    body: `Closes #${String(issue)}\nBody.`,
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(issue)}`,
    headSha: SAMPLE_SHA,
    checks: [],
    reviews: [],
    reviewComments: [],
  };
}

function boardPull(number: number, issue: number, patch: Partial<BoardPull> = {}): BoardPull {
  return {
    number,
    draft: false,
    branch: `issue-${String(issue)}`,
    headSha: SAMPLE_SHA,
    body: `Closes #${String(issue)}\nBody.`,
    labels: [],
    updatedAt: 'p1',
    ...patch,
  };
}

function boardOf(issues: readonly IssueSnapshot[], pulls: readonly BoardPull[]): Board {
  return {
    issues: issues.map((issue) => ({
      number: issue.number,
      title: issue.title,
      labels: issue.labels,
      createdAt: issue.createdAt,
      body: issue.body,
      blockedBy: 0,
      blocking: 0,
      updatedAt: 'i1',
    })),
    pulls,
    claimRefs: new Set(),
    now: 0,
  };
}

function rebuildRig(
  issues: readonly IssueSnapshot[],
  pulls: readonly PullSnapshot[],
  pullLabels: Readonly<Record<number, readonly string[]>>,
  seed: CandidateSeed = {},
): CandidateRig {
  return candidateRig({ issues, pulls, pullLabels, ...seed });
}

async function rebuild(r: CandidateRig, board: Board): Promise<void> {
  const result = await rebuildStageViews(r.ports, board)({});
  if (result.kind !== 'ok') panic(new Error(`rebuildStageViews did not return: ${result.kind}`));
}

function methods(r: CandidateRig): readonly string[] {
  return r.tracker.calls.map((call) => call.method);
}

function seven(): {
  readonly issues: readonly IssueSnapshot[];
  readonly pulls: readonly PullSnapshot[];
  readonly board: Board;
} {
  const issues = [11, 12, 13, 14, 15, 16, 17].map((n) => redIssue(n));
  const pulls = issues.map((issue) => pullSnapshot(issue.number + 50, issue.number));
  const board = boardOf(
    issues,
    pulls.map((pull) => boardPull(pull.number, pull.number - 50)),
  );
  return { issues, pulls, board };
}

describe('stage rebuild: unit tests generated from this BDD description: Given the board of open issues and open PRs, When the claim tick rebuilds the stage label of each open PR, Then each PR that starts with Closes #<n> and differs from the stage label of its issue is repaired from fresh reads, at most five in one tick, each change is checked once, a failed repair is tried again in the next tick, and a PR that matches, has no Closes line or has no open issue costs no call', () => {
  it('[ADSR-01] a PR with no label and an issue with stage:red gets stage:red, and its key is seen (valid)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    await rebuild(r, boardOf([redIssue(7)], [boardPull(61, 7)]));
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:red']);
    expect([...r.memory.stageSeen]).toStrictEqual(['61@p1#7@i1']);
    expect(methods(r)).toStrictEqual(['issue', 'pullLabels', 'labelPull']);
  });

  it('[ADSR-02] a board whose PR labels match costs no tracker call (valid)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], {
      61: ['stage:red', 'scope:tools'],
    });
    const board = boardOf(
      [redIssue(7)],
      [boardPull(61, 7, { labels: ['scope:tools', 'stage:red'] })],
    );
    await rebuild(r, board);
    expect(r.tracker.calls).toStrictEqual([]);
    expect(stageKeysOf(board)).toStrictEqual([]);
  });

  it('[ADSR-03] a PR with no Closes line, a PR whose issue is not on the board and an issue with no stage label and a PR with no stage label cost no tracker call (invalid)', async () => {
    const plain = sampleIssue({ number: 8, labels: ['priority:P1'] });
    const r = rebuildRig([redIssue(7), plain], [pullSnapshot(61, 7)], {});
    const board = boardOf(
      [plain],
      [
        boardPull(61, 7, { body: 'No closing line.' }),
        boardPull(62, 9),
        boardPull(63, 8, { labels: ['scope:tools'] }),
      ],
    );
    await rebuild(r, board);
    expect(r.tracker.calls).toStrictEqual([]);
    expect(stageDriftOf(board, new Set())).toStrictEqual([]);
  });

  it('[ADSR-04] seven drifted PRs: the first pass repairs five, the second repairs the last two (valid)', async () => {
    const { issues, pulls, board } = seven();
    const r = rebuildRig(issues, pulls, {});
    await rebuild(r, board);
    const first = pulls.filter((pull) => r.tracker.pullLabelsOf(pull.number).length > 0);
    expect(STAGE_REBUILD_CAP).toBe(5);
    expect(first.map((pull) => pull.number)).toStrictEqual([61, 62, 63, 64, 65]);
    await rebuild(r, board);
    const second = pulls.filter((pull) => r.tracker.pullLabelsOf(pull.number).length > 0);
    expect(second).toHaveLength(7);
    expect(r.tracker.pullLabelsOf(67)).toStrictEqual(['stage:red']);
  });

  it('[ADSR-05] a stale board that shows drift on a fixed PR costs two reads and no labelPull, and the next pass with the same board costs no call (valid)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: ['stage:red'] });
    const stale = boardOf([redIssue(7)], [boardPull(61, 7)]);
    await rebuild(r, stale);
    expect(methods(r)).toStrictEqual(['issue', 'pullLabels']);
    await rebuild(r, stale);
    expect(methods(r)).toStrictEqual(['issue', 'pullLabels']);
  });

  it('[ADSR-06] a labelPull outage leaves the key unseen, and the next pass repairs the PR (exceptional)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    const board = boardOf([redIssue(7)], [boardPull(61, 7)]);
    r.tracker.failNext('labelPull', 'outage');
    await rebuild(r, board);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual([]);
    expect(r.memory.stageSeen.size).toBe(0);
    expect(r.log.events.map((event) => event.event)).toStrictEqual(['stage-copy-failed']);
    await rebuild(r, board);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:red']);
    expect(r.memory.stageSeen.size).toBe(1);
  });

  it('[ADSR-07] claimForFreeSlots with a free slot and a drifted PR on the board claims first, then labels the PR (valid)', async () => {
    const waiting = sampleIssue({ number: 9, labels: ['stage:approval'] });
    const r = candidateRig({
      issues: [redIssue(7), waiting],
      pulls: [pullSnapshot(61, 9)],
      pullLabels: { 61: ['stage:plan'] },
      numbers: [7, 9],
      boardPulls: [boardPull(61, 9, { labels: ['stage:plan'] })],
    });
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value.claimed).toHaveLength(1);
    const order = methods(r);
    expect(order.indexOf('postComment')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('postComment')).toBeLessThan(order.indexOf('labelPull'));
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:approval']);
  });

  it('[ADSR-08] a board read that fails makes no rebuild call (exceptional)', async () => {
    const r = candidateRig({
      issues: [redIssue(7)],
      pulls: [pullSnapshot(61, 7)],
      pullLabels: { 61: [] },
      boardPulls: [boardPull(61, 7)],
      failure: new PickError({ message: 'no token' }),
    });
    await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    expect(
      methods(r).filter((name) => name === 'pullLabels' || name === 'labelPull'),
    ).toStrictEqual([]);
  });

  it('[ADSR-09] a seen key whose PR is gone from the board is dropped from the memory (valid)', async () => {
    const r = rebuildRig([redIssue(7)], [], {});
    r.memory.stageSeen.add('61@p1#7@i1');
    await rebuild(r, boardOf([redIssue(7)], []));
    expect([...r.memory.stageSeen]).toStrictEqual([]);
  });

  it('[ADSR-10] an issue with no stage label and a PR that holds a stage label: the rebuild removes the stage label and keeps the others (valid)', async () => {
    const plain = sampleIssue({ number: 8, labels: ['priority:P1'] });
    const r = rebuildRig([plain], [pullSnapshot(63, 8)], { 63: ['stage:red', 'scope:tools'] });
    await rebuild(
      r,
      boardOf([plain], [boardPull(63, 8, { labels: ['stage:red', 'scope:tools'] })]),
    );
    expect(r.tracker.pullLabelsOf(63)).toStrictEqual(['scope:tools']);
  });
});
