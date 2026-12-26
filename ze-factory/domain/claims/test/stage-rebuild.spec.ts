import { comment } from '../src/testkit/claim-rig.ts';
import type { CandidateSeed } from '../src/testkit/candidate-rig.ts';
import { OLD_ISO } from '../src/testkit/candidate-rig.ts';
import { historyStage } from '../src/stage-history.ts';
import { sampleSnapshot } from '@better-effect/zf-testkit';
import { err, ok, op, panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { PickError } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import { sampleIssue } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import {
  STAGE_RETRY_BASE_MS,
  STAGE_RETRY_MAX_MS,
  stageRetryMs,
  STAGE_REBUILD_CAP,
  STAGE_REBUILD_LIMIT_MS,
  rebuildStageViews,
  stageDriftOf,
  stageKeysOf,
} from '../src/stage-rebuild.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import {
  OUTAGE,
  boardOf,
  boardPull,
  methods,
  portsWith,
  pullSnapshot,
  rebuild,
  rebuildRig,
  seven,
} from './support/stage-rebuild-world.ts';

describe('stage rebuild: unit tests generated from this BDD description: Given the board of open issues and open PRs, When the claim tick rebuilds the stage label of each open PR, Then each PR that starts with Closes #<n> and differs from the stage label of its issue is repaired from fresh reads, at most five in one tick and at most one in a tick that claimed (so a busy runner never starves the rebuild), each change is checked once, a failed repair is tried again in the next tick, a PR that matches, has no Closes line or has no open issue costs no call, the PR is read before the issue, a pass stops at its first failed copy and at its time limit, a PR that failed waits with a doubling backoff until its wait ends or it changes, and a rebuild that throws never changes the result of the tick', () => {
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
    await r.clock.advance(STAGE_RETRY_BASE_MS);
    await rebuild(r, board);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:red']);
    expect(r.memory.stageSeen.size).toBe(1);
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

  it('[ADSR-15] five PRs that always fail wait for their backoff, so a sixth PR is repaired on a later tick (exceptional)', async () => {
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
    expect(passes).toBe(6);
    expect(tried.filter((pr) => pr === 61)).toHaveLength(1);
  });

  it('[ADSR-16] a PR that failed waits, and is tried at once when its updated_at changes (valid)', async () => {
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
    expect(tried).toBe(1);
    const changed = boardOf([redIssue(7)], [boardPull(61, 7, { updatedAt: 'p2' })]);
    await rebuild(r, changed);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:red']);
  });

  it('[ADSR-36] the wait after a failure is 10 minutes, doubles and stops at 6 hours (valid)', () => {
    expect(stageRetryMs(1)).toBe(STAGE_RETRY_BASE_MS);
    expect(stageRetryMs(2)).toBe(2 * STAGE_RETRY_BASE_MS);
    expect(stageRetryMs(3)).toBe(4 * STAGE_RETRY_BASE_MS);
    expect(stageRetryMs(7)).toBe(STAGE_RETRY_MAX_MS);
    expect(stageRetryMs(40)).toBe(STAGE_RETRY_MAX_MS);
    expect(stageRetryMs(0)).toBe(STAGE_RETRY_BASE_MS);
  });

  it('[ADSR-37] a PR that failed is tried again after its wait, and a fresh failure doubles the wait (valid)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    let tried = 0;
    const failing = portsWith(r, {
      labelPull: () => {
        tried += 1;
        return async () => Promise.resolve(err(OUTAGE));
      },
    });
    const board = boardOf([redIssue(7)], [boardPull(61, 7)]);
    await rebuildStageViews(failing, board)({});
    await r.clock.advance(STAGE_RETRY_BASE_MS - 1);
    await rebuildStageViews(failing, board)({});
    expect(tried).toBe(1);
    await r.clock.advance(1);
    await rebuildStageViews(failing, board)({});
    expect(tried).toBe(2);
    await r.clock.advance(STAGE_RETRY_BASE_MS);
    await rebuildStageViews(failing, board)({});
    expect(tried).toBe(2);
    await r.clock.advance(STAGE_RETRY_BASE_MS);
    await rebuildStageViews(failing, board)({});
    expect(tried).toBe(3);
  });

  it('[ADSR-38] a PR that was repaired after a wait leaves no failure in the memory (valid)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    let broken = true;
    const flaky = portsWith(r, {
      labelPull: (pr, change) =>
        broken ? async () => Promise.resolve(err(OUTAGE)) : r.tracker.labelPull(pr, change),
    });
    const board = boardOf([redIssue(7)], [boardPull(61, 7)]);
    await rebuildStageViews(flaky, board)({});
    expect(r.memory.stageFailed.size).toBe(1);
    broken = false;
    await r.clock.advance(STAGE_RETRY_BASE_MS);
    await rebuildStageViews(flaky, board)({});
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:red']);
    expect(r.memory.stageFailed.size).toBe(0);
    expect(r.memory.stageSeen.size).toBe(1);
  });

  it('[ADSR-39] the failure memory drops a key that is not on the board, so it stays as small as the board (exceptional)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    const failing = portsWith(r, {
      labelPull: () => async () => Promise.resolve(err(OUTAGE)),
    });
    await rebuildStageViews(failing, boardOf([redIssue(7)], [boardPull(61, 7)]))({});
    expect(r.memory.stageFailed.size).toBe(1);
    await rebuildStageViews(failing, boardOf([], []))({});
    expect(r.memory.stageFailed.size).toBe(0);
  });

  it('[ADSR-30] the rebuild copies no stage label to an outside PR with Closes #n on line 1 and another branch (invalid)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    const outsider = boardPull(61, 7, { branch: 'patch-1', trusted: false });
    const board = boardOf([redIssue(7)], [outsider]);
    await rebuild(r, board);
    expect(stageKeysOf(board)).toStrictEqual([]);
    expect(r.tracker.calls).toStrictEqual([]);
    const member = boardOf([redIssue(7)], [{ ...outsider, trusted: true }]);
    expect(stageKeysOf(member).map((drift) => drift.pull)).toStrictEqual([61]);
    const branched = boardOf([redIssue(7)], [{ ...outsider, branch: 'issue-7' }]);
    expect(stageKeysOf(branched).map((drift) => drift.pull)).toStrictEqual([61]);
  });

  it('[ADSR-31] the rebuild uses the PR that the pick rule chooses when two PRs close one issue (valid)', () => {
    const board = boardOf(
      [redIssue(7)],
      [boardPull(61, 7, { branch: 'other' }), boardPull(62, 7), boardPull(63, 7)],
    );
    expect(stageKeysOf(board).map((drift) => drift.pull)).toStrictEqual([62]);
  });

  it('[ADSR-35] the rebuild copies no stage label to a fork PR, also with the branch issue-n or a trusted author (invalid)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    const fork = boardPull(61, 7, { trusted: false, sameRepository: false });
    const board = boardOf([redIssue(7)], [fork]);
    await rebuild(r, board);
    expect(stageKeysOf(board)).toStrictEqual([]);
    expect(r.tracker.calls).toStrictEqual([]);
    const trustedFork = boardOf([redIssue(7)], [{ ...fork, trusted: true }]);
    expect(stageKeysOf(trustedFork)).toStrictEqual([]);
  });
});

describe('issue stage recovery before the worker shortlist', () => {
  const hotfix = redIssue(7, ['priority:hotfix', 'scope:tools']);
  async function pick(seed: CandidateSeed) {
    const r = candidateRig(seed);
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') return panic(new Error(result.kind));
    return { tracker: r.tracker, claimed: result.value.claimed };
  }
  it('claims a new hotfix in the same pass, ahead of normal planning', async () => {
    const { tracker, claimed } = await pick({
      issues: [redIssue(8, ['stage:plan']), hotfix],
      numbers: [8, 7],
    });
    expect(tracker.issueOf(7)?.labels).toEqual([...hotfix.labels, 'stage:plan']);
    expect(claimed[0]).toMatchObject({ issue: 7, state: 'plan' });
  });
  it('restores a handoff for ordinary work and ignores unrelated later comments', async () => {
    const { tracker } = await pick({
      issues: [redIssue(7, [])],
      comments: {
        7: [
          comment(1, OLD_ISO, 'PLAN READY round=1 planner=foo model=claude'),
          comment(2, '2026-12-17T11:00:00Z', 'FYI'),
        ],
      },
    });
    expect(tracker.issueOf(7)?.labels).toEqual(['stage:plan-review']);
  });
  it('protects backlog, existing labels, reserved items and active claims', async () => {
    for (const labels of [
      [],
      ['stage:red'],
      ['stage:red', 'stage:green'],
      ['priority:hotfix', 'wait:owner'],
      ['priority:hotfix', 'kind:decision'],
      ['priority:hotfix', 'epic'],
    ]) {
      const { tracker } = await pick({ issues: [redIssue(7, labels)] });
      expect(
        tracker.calls.some(
          (c) =>
            c.method === 'addLabel' &&
            c.args.some((arg) => typeof arg === 'string' && arg.startsWith('stage:')),
        ),
      ).toBe(false);
    }
    const { tracker } = await pick({ issues: [hotfix], refs: ['claim/red-7'] });
    expect(tracker.issueOf(7)?.labels).toEqual(hotfix.labels);
  });
  it('uses the PR review and current head instead of falling back to plan', () => {
    for (const headSha of ['abcd', 'new']) {
      const pull = {
        ...pullSnapshot(22, 7),
        headSha,
        reviews: [
          {
            id: 2,
            author: 'reviewer',
            state: 'APPROVED',
            commitId: 'abcd',
            body: 'VERDICT: APPROVED\nROUND: 1\nstage=code-review sha=abcd',
            submittedAt: '2026-12-17T11:00:00Z',
            url: '',
            trusted: true,
          },
        ],
      };
      const snapshot = sampleSnapshot({
        issue: hotfix,
        pull,
        issueComments: [
          comment(1, OLD_ISO, 'GREEN READY round=1 worker=foo model=claude sha=abcd'),
        ],
      });
      expect(historyStage(snapshot)).toBe(headSha === 'abcd' ? 'merge' : 'code-review');
    }
  });
  it('checks the approved test commit and preserves terminal or ambiguous history', () => {
    const ready = comment(1, OLD_ISO, 'RED READY round=1 worker=foo model=claude sha=abc');
    const stage = (body: string) =>
      historyStage(
        sampleSnapshot({
          issue: hotfix,
          issueComments: [ready, comment(2, '2026-12-17T11:00:00Z', body)],
        }),
      );
    expect(stage('VERDICT: APPROVED\nROUND: 1\nstage=red-review sha=abc')).toBe('green');
    expect(stage('VERDICT: APPROVED\nROUND: 1\nstage=red-review sha=old')).toBe('red-review');
    expect(stage('VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=red-review')).toBe('red');
    expect(stage('VERDICT: APPROVED\nROUND: 1\nstage=unknown')).toBeUndefined();
  });

  it('leaves blocked hotfixes out of planning', async () => {
    const result = await pick({
      issues: [hotfix],
      blockers: { 7: [{ number: 8, open: true, labels: [] }] },
    });
    expect(result.claimed).toHaveLength(0);
    expect(result.tracker.issueOf(7)?.labels).toEqual(hotfix.labels);
  });
  it('does not reopen terminal plans or guess through a malformed handoff', () => {
    const plan = comment(1, OLD_ISO, 'PLAN READY round=1 planner=foo model=claude');
    for (const conclusion of ['Not needed', '**Not needed**']) {
      for (const body of [
        'VERDICT: APPROVED\nROUND: 1\nstage=plan-review',
        'GREEN READY malformed',
      ]) {
        expect(
          historyStage(
            sampleSnapshot({
              issue: { ...hotfix, body: `## Conclusion\n${conclusion}` },
              issueComments: [plan, comment(2, '2026-12-17T11:00:00Z', body)],
            }),
          ),
        ).toBeUndefined();
      }
    }
  });
  it('follows explicit owner answers while ignoring markers for another issue', () => {
    const issueComments = [
      comment(1, OLD_ISO, 'ANSWER (owner, today): stage=green'),
      comment(2, '2026-12-17T11:00:00Z', 'PLAN GAP: issue=#22'),
    ];
    expect(historyStage(sampleSnapshot({ issue: hotfix, issueComments }))).toBe('green');
  });

  it('[ADSR-40] a copy that was never sent starts no backoff, and the next pass repairs the PR; an outage starts one (valid, exceptional)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    const board = boardOf([redIssue(7)], [boardPull(61, 7)]);
    const unsent = new TrackerError({
      message: 'low',
      class: 'rate-limited',
      status: undefined,
      write: true,
      refused: 'budget-low',
    });
    const held = portsWith(r, { labelPull: () => async () => Promise.resolve(err(unsent)) });
    await rebuildStageViews(held, board)({});
    expect(r.memory.stageFailed.size).toBe(0);
    expect(r.memory.stageSeen.size).toBe(0);
    await rebuild(r, board);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:red']);
  });
});
