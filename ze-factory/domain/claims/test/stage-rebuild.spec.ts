import { err, ok, op, panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { PickError } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import type { Board, BoardPull, IssueSnapshot, PullSnapshot } from '@better-effect/zf-model';
import type { TrackerPort } from '@better-effect/zf-ports';
import { SAMPLE_SHA, sampleIssue } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import {
  STAGE_BUSY_CAP,
  STAGE_BUSY_LIMIT_MS,
  STAGE_FAIL_LIMIT,
  STAGE_REBUILD_CAP,
  STAGE_REBUILD_LIMIT_MS,
  rebuildStageViews,
  stageDriftOf,
  stageKeysOf,
} from '../src/stage-rebuild.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig, CandidateSeed } from '../src/testkit/candidate-rig.ts';
import type { CandidatePorts } from '../src/candidate-ports.ts';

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

function portsWith(r: CandidateRig, patch: Partial<TrackerPort>): CandidatePorts {
  return { ...r.ports, tracker: { ...r.tracker, ...patch } };
}

const OUTAGE = new TrackerError({
  message: 'down',
  class: 'outage',
  status: 502,
  write: true,
});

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

describe('stage rebuild: unit tests generated from this BDD description: Given the board of open issues and open PRs, When the claim tick rebuilds the stage label of each open PR, Then each PR that starts with Closes #<n> and differs from the stage label of its issue is repaired from fresh reads, at most five in one tick and at most one in a tick that claimed (so a busy runner never starves the rebuild), each change is checked once, a failed repair is tried again in the next tick, a PR that matches, has no Closes line or has no open issue costs no call, the PR is read before the issue, a tick that claims runs no rebuild, a pass stops at its first failed copy and at its time limit, a PR that failed twice is skipped until it changes, and a rebuild that throws never changes the result of the tick', () => {
  it('[ADSR-01] a PR with no label and an issue with stage:red gets stage:red, and its key is seen (valid)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    await rebuild(r, boardOf([redIssue(7)], [boardPull(61, 7)]));
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:red']);
    expect([...r.memory.stageSeen]).toStrictEqual(['61@p1#7@i1']);
    expect(methods(r)).toStrictEqual(['pullLabels', 'issue', 'labelPull']);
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
    expect(methods(r)).toStrictEqual(['pullLabels', 'issue']);
    await rebuild(r, stale);
    expect(methods(r)).toStrictEqual(['pullLabels', 'issue']);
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

  it('[ADSR-07] claimForFreeSlots that claims an item repairs at most one drifted PR, so a busy runner never starves the rebuild (valid)', async () => {
    const waiting = [8, 9, 10].map((n) => sampleIssue({ number: n, labels: ['stage:approval'] }));
    const r = candidateRig({
      issues: [redIssue(7), ...waiting],
      pulls: [61, 62, 63].map((n) => pullSnapshot(n, n - 53)),
      pullLabels: { 61: ['stage:plan'], 62: ['stage:plan'], 63: ['stage:plan'] },
      numbers: [7, 8, 9, 10],
      boardPulls: [61, 62, 63].map((n) => boardPull(n, n - 53, { labels: ['stage:plan'] })),
    });
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value.claimed).toHaveLength(1);
    expect(methods(r)).toContain('postComment');
    expect(methods(r).filter((name) => name === 'labelPull')).toHaveLength(1);
    expect([61, 62, 63].map((n) => r.tracker.pullLabelsOf(n))).toStrictEqual([
      ['stage:approval'],
      ['stage:plan'],
      ['stage:plan'],
    ]);
    expect(STAGE_BUSY_CAP).toBe(1);
    expect(STAGE_BUSY_LIMIT_MS).toBe(5000);
  });

  it('[ADSR-17] the busy cap repairs the next PR in the next pass until none is left, so no drifted PR waits for ever (valid)', async () => {
    const { issues, pulls, board } = seven();
    const r = rebuildRig(issues, pulls, {});
    for (let pass = 1; pass <= 7; pass += 1) {
      await rebuildStageViews(r.ports, board, STAGE_BUSY_LIMIT_MS, STAGE_BUSY_CAP)({});
      expect(methods(r).filter((name) => name === 'labelPull')).toHaveLength(pass);
    }
    await rebuildStageViews(r.ports, board, STAGE_BUSY_LIMIT_MS, STAGE_BUSY_CAP)({});
    expect(methods(r).filter((name) => name === 'labelPull')).toHaveLength(7);
    expect(pulls.map((pull) => r.tracker.pullLabelsOf(pull.number))).toStrictEqual(
      pulls.map(() => ['stage:red']),
    );
  });

  it('[ADSR-18] a labelPull outage in a claiming tick leaves the claim as it was and the PR unseen for the next pass (exceptional)', async () => {
    const waiting = sampleIssue({ number: 9, labels: ['stage:approval'] });
    const r = candidateRig({
      issues: [redIssue(7), waiting],
      pulls: [pullSnapshot(61, 9)],
      pullLabels: { 61: ['stage:plan'] },
      numbers: [7, 9],
      boardPulls: [boardPull(61, 9, { labels: ['stage:plan'] })],
    });
    r.tracker.failNext('labelPull', 'outage');
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value.claimed).toHaveLength(1);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:plan']);
    expect(r.memory.stageSeen.size).toBe(0);
    expect(r.memory.stageFailed.size).toBe(1);
  });

  it('[ADSR-19] a claiming tick whose pass does not end in the busy limit logs stage-rebuild-timeout and keeps its claim (exceptional)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    const slow = portsWith(r, {
      pullLabels: () =>
        op<{ errors: TrackerError }>('slow-pull-labels')(async (ctx) => {
          await ctx.sleep(60_000);
          return ctx.fail(OUTAGE);
        }),
    });
    const board = boardOf([redIssue(7)], [boardPull(61, 7)]);
    const result = await rebuildStageViews(slow, board, 20, STAGE_BUSY_CAP)({});
    expect(result.kind).toBe('ok');
    expect(r.log.events.map((event) => event.event)).toStrictEqual(['stage-rebuild-timeout']);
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

  it('[ADSR-11] claimForFreeSlots that claims nothing and finds a drifted PR labels the PR from fresh reads (valid)', async () => {
    const waiting = sampleIssue({ number: 9, labels: ['stage:approval'] });
    const r = candidateRig({
      issues: [waiting],
      pulls: [pullSnapshot(61, 9)],
      pullLabels: { 61: ['stage:plan'] },
      numbers: [9],
      boardPulls: [boardPull(61, 9, { labels: ['stage:plan'] })],
    });
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value.claimed).toStrictEqual([]);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:approval']);
  });

  it('[ADSR-12] the pass stops at the first failed copy and makes no further call (exceptional)', async () => {
    const issues = [11, 12, 13].map((n) => redIssue(n));
    const pulls = [61, 62, 63].map((n) => pullSnapshot(n, n - 50));
    const r = rebuildRig(issues, pulls, {});
    r.tracker.failNext('labelPull', 'outage');
    await rebuild(
      r,
      boardOf(
        issues,
        pulls.map((pull) => boardPull(pull.number, pull.number - 50)),
      ),
    );
    expect(methods(r).filter((name) => name === 'labelPull')).toHaveLength(1);
    expect(methods(r)).toStrictEqual(['pullLabels', 'issue', 'labelPull']);
    expect([62, 63].map((n) => r.tracker.pullLabelsOf(n))).toStrictEqual([[], []]);
  });

  it('[ADSR-13] a pass that does not end in its limit logs stage-rebuild-timeout and returns without failing (exceptional)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    const slow = portsWith(r, {
      pullLabels: () =>
        op<{ errors: TrackerError }>('slow-pull-labels')(async (ctx) => {
          await ctx.sleep(60_000);
          return ctx.fail(OUTAGE);
        }),
    });
    const board = boardOf([redIssue(7)], [boardPull(61, 7)]);
    const result = await rebuildStageViews(slow, board, 20)({});
    expect(result.kind).toBe('ok');
    expect(r.log.events.map((event) => event.event)).toStrictEqual(['stage-rebuild-timeout']);
    expect(r.log.events[0]?.detail).toStrictEqual({ limitMs: 20 });
    expect(r.memory.stageSeen.size).toBe(0);
    expect(STAGE_REBUILD_LIMIT_MS).toBe(30_000);
  });

  it('[ADSR-14] a rebuild that throws logs stage-rebuild-failed and the claim tick keeps its result (exceptional)', async () => {
    const waiting = sampleIssue({ number: 9, labels: ['stage:approval'] });
    const r = candidateRig({
      issues: [waiting],
      pulls: [pullSnapshot(61, 9)],
      pullLabels: { 61: ['stage:plan'] },
      numbers: [9],
      boardPulls: [boardPull(61, 9, { labels: ['stage:plan'] })],
    });
    const ports = portsWith(r, {
      pullLabels: () => async () => {
        await Promise.reject(new Error('boom'));
        return ok({ number: 61, state: 'open', body: '', labels: [] });
      },
    });
    const result = await claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value).toMatchObject({
      claimed: [],
      boardFailure: undefined,
      fatal: undefined,
    });
    expect(result.value.idle).toHaveLength(1);
    const failed = r.log.events.find((event) => event.event === 'stage-rebuild-failed');
    expect(failed?.detail).toStrictEqual({ message: 'boom' });
  });

  it('[ADSR-15] five PRs that always fail are skipped after two failures each, so a sixth PR is repaired on a later tick (exceptional)', async () => {
    const issues = [11, 12, 13, 14, 15, 16].map((n) => redIssue(n));
    const pulls = [61, 62, 63, 64, 65, 66].map((n) => pullSnapshot(n, n - 50));
    const r = rebuildRig(issues, pulls, {});
    const tried: number[] = [];
    const failing = portsWith(r, {
      labelPull: (pr, change) => {
        tried.push(pr);
        return pr <= 65
          ? async () => Promise.resolve(err(OUTAGE))
          : r.tracker.labelPull(pr, change);
      },
    });
    const board = boardOf(
      issues,
      pulls.map((pull) => boardPull(pull.number, pull.number - 50)),
    );
    let passes = 0;
    while (r.tracker.pullLabelsOf(66).length === 0 && passes < 20) {
      await rebuildStageViews(failing, board)({});
      passes += 1;
    }
    expect(r.tracker.pullLabelsOf(66)).toStrictEqual(['stage:red']);
    expect(passes).toBe(STAGE_FAIL_LIMIT * 5 + 1);
    expect(tried.filter((pr) => pr === 61)).toHaveLength(STAGE_FAIL_LIMIT);
  });

  it('[ADSR-16] a PR that failed twice is tried again when its updated_at changes (valid)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    let tried = 0;
    const failing = portsWith(r, {
      labelPull: () => {
        tried += 1;
        return async () => Promise.resolve(err(OUTAGE));
      },
    });
    const board = boardOf([redIssue(7)], [boardPull(61, 7)]);
    for (let pass = 0; pass < 4; pass += 1) await rebuildStageViews(failing, board)({});
    expect(tried).toBe(STAGE_FAIL_LIMIT);
    const changed = boardOf([redIssue(7)], [boardPull(61, 7, { updatedAt: 'p2' })]);
    await rebuild(r, changed);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:red']);
  });
});
