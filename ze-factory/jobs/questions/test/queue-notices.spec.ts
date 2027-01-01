import { describe, it, expect } from '@rstest/core';
import { boardIssue, boardPull } from '@better-effect/zf-job-contract/testkit';
import { sampleIssue, SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import {
  LOG,
  QUEUE,
  SWEEP,
  HOUR,
  ago,
  drops,
  label,
  queueWorld,
  red,
  start,
  when,
  pair,
} from './support/queue-world.ts';
import type { QueueWorld } from './support/queue-world.ts';

const idle = '## Waits for more than 4 hours';
const silent = '## A runner is silent';
const dropped = '## Workers take it and drop it';
const unread = 'not read in this pass';
const log = sampleIssue({ number: LOG, labels: [SWEEP] });
const active = { issues: [log], comments: { [LOG]: [start(3)] } };
const minute = (age: number) => `${ago(age).slice(0, 16).replace('T', ' ')} UTC`;
const closed = (age: number) => ({ number: 8, open: false, labels: [], closedAt: ago(age) });
const block = { number: 8, open: true, labels: [] };
const decision = { ...block, labels: ['kind:decision'] };
const agreed = { ...block, labels: ['kind:decision', 'decided-by:models', 'stage:approval'] };
const blocked = (stage: string, hours = 6) =>
  boardIssue(1, [`stage:${stage}`], { blockedBy: 1, updatedAt: ago(hours) });
const times = (h: number) => ({ 1: { 'stage:red': label(h) } });
const writes = (w: QueueWorld) =>
  w.tracker.calls
    .map((c) => c.method)
    .filter((method) =>
      ['editIssueBody', 'postComment', 'removeLabel', 'addLabel', 'closeIssue'].includes(method),
    );
const reads = (w: QueueWorld) => w.tracker.calls.filter((c) => c.method === 'labelTimes').length;
const hours = async (h: number) => queueWorld({ labelTimes: times(h) }).run();
const agreement = (h: number) => Object.fromEntries(agreed.labels.map((l) => [l, label(h)]));
describe('runner and work notices', () => {
  it('[QJN-01] puts both notices above owner questions', async () => {
    const w = queueWorld({
      ...active,
      board: [red(), boardIssue(2, ['wait:owner'])],
      comments: { ...active.comments, 2: [when(3, 3, '## Q46: which?')] },
    });
    const body = await w.run();
    expect(body).toContain(silent);
    expect(body).toContain('octo/mac');
    expect(body).toContain(minute(3));
    expect(body).toContain('Start it again');
    expect(body).toContain(
      `- P2 [#1](https://github.com/${SAMPLE_REPOSITORY}/issues/1) Issue 1: red, waits since ${minute(6)}; no reason known.`,
    );
    expect(body.indexOf(silent)).toBeLessThan(body.indexOf(idle));
    expect(body.indexOf(idle)).toBeLessThan(body.indexOf('## Questions'));
  });
  it('[QJN-02] omits empty notices', async () => {
    const empty = queueWorld({ board: [] });
    const body = await empty.run();
    expect(empty.tracker.calls.some((c) => c.method === 'issuesWithLabel')).toBe(true);
    for (const h of [idle, silent, dropped]) expect(body).not.toContain(h);
  });
  it('[QJN-03] 4 hours is too soon', async () => {
    expect(await hours(4)).not.toContain(idle);
    expect(await hours(4 + 1 / 60)).toContain(idle);
  });
  it('[QJN-04] ten oldest waits and a count', async () => {
    const board = Array.from({ length: 12 }, (_, i) => red(i + 1));
    const labelTimes = Object.fromEntries(
      board.map((i) => [i.number, { 'stage:red': label(i.number + 5) }]),
    );
    const body = await queueWorld({ board, labelTimes }).run();
    expect(body.match(/- P2 /gu)).toHaveLength(10);
    expect(body.indexOf('[#12]')).toBeLessThan(body.indexOf('[#4]'));
    expect(body).toMatch(/^2 more\.$/mu);
    expect(await queueWorld({ board: board.slice(0, 10) }).run()).not.toMatch(/^\d+ more\.$/mu);
  });
  it('[QJN-05] stable waits stay cached with no edit', async () => {
    const w = queueWorld();
    const before = await w.run();
    const read = reads(w);
    expect(read).toBeGreaterThan(0);
    await w.kit.clock.advance(HOUR);
    expect(await w.run()).toBe(before);
    expect(reads(w)).toBe(read);
    expect(writes(w)).toEqual(['editIssueBody']);
  });
  it('[QJN-06] a failed read is retried', async () => {
    for (const method of ['labelTimes', 'comments'] as const) {
      const w = queueWorld();
      w.tracker.failNext(method, 'ambiguous-write');
      expect((await w.run()).toLowerCase()).toContain(`${unread}: #1`);
      expect(await w.run()).toContain('waits since');
    }
  });
  it('[QJN-07] sweep and comment failures stay visible', async () => {
    for (const method of ['issuesWithLabel', 'comments'] as const) {
      const w = queueWorld({ ...active, board: [] });
      w.tracker.failNext(method, 'ambiguous-write');
      expect((await w.run()).toLowerCase()).toContain(unread);
    }
  });
  it('[QJN-08] an expired pass leaves the queue unchanged and no stale cache entry', async () => {
    const w = queueWorld({ old: 'owner note' });
    expect(await w.run(() => false)).toBe('owner note');
    expect(writes(w)).toEqual([]);
    expect(await w.run()).toContain('waits since');
  });
  it('[QJN-09] missing label time is unread', async () => {
    expect((await queueWorld({ labelTimes: {} }).run()).toLowerCase()).toContain(`${unread}: #1`);
  });
  it('[QJN-10] a fresh PR verdict and an updated PR are read', async () => {
    const pr = { ...boardPull(9, 1), updatedAt: ago(2) };
    const w = queueWorld({
      board: [blocked('red-review')].map((b) => ({ ...b, blockedBy: 0 })),
      prs: [pr],
      comments: { 9: [when(2, 2, 'VERDICT: APPROVED')] },
    });
    expect(await w.run()).toContain('review approved');
    const n = reads(w);
    w.kit.board.pulls = [{ ...pr, updatedAt: ago(1) }];
    await w.run();
    expect(reads(w)).toBeGreaterThan(n);
  });
  it('[QJN-11] no updated time forces rereads', async () => {
    for (const w of [
      queueWorld({ board: [boardIssue(1, ['stage:red'])] }),
      queueWorld({ prs: [boardPull(9, 1)] }),
    ]) {
      await w.run();
      const n = reads(w);
      await w.run();
      expect(reads(w)).toBeGreaterThan(n);
    }
  });
  it('[QJN-12] invalid stored facts are discarded', async () => {
    for (const stored of [
      { version: 1, idle: { 1: { key: 4 } }, waits: {} },
      { version: 7, idle: { 1: {} } },
    ])
      expect(await queueWorld({ stored }).run()).toContain('waits since');
  });
  it('[QJN-13] the queue is the only write', async () => {
    const w = queueWorld(active);
    await w.run();
    expect(writes(w)).toEqual(['editIssueBody']);
    expect(w.tracker.issueOf(QUEUE)?.body).toContain(idle);
  });
  it('[QJN-14] limits log comments to seven days', async () => {
    const w = queueWorld(active);
    await w.run();
    expect(w.tracker.calls).toContainEqual(
      expect.objectContaining({ method: 'comments', args: [LOG, ago(168)] }),
    );
  });
  it('[QJN-15] a recent unblock or wait end postpones the notice', async () => {
    for (const age of [1, 5]) {
      const ended = { 1: { 'stage:red': label(72), 'wait:owner': { on: ago(24), off: ago(age) } } };
      for (const w of [
        queueWorld({ labelTimes: ended }),
        queueWorld({ labelTimes: times(72), blockers: { 1: [closed(age)] } }),
      ]) {
        const body = await w.run();
        expect(body.includes(idle)).toBe(age === 5);
        if (age === 5) expect(body).toContain(minute(age));
      }
    }
  });
  it('[QJN-16] missing or unreadable close dates give a warning', async () => {
    for (const bad of [
      { ...block, open: false },
      { ...closed(5), closedAt: 'bad' },
    ])
      expect((await queueWorld({ blockers: { 1: [bad] } }).run()).toLowerCase()).toContain(unread);
    const w = queueWorld();
    w.tracker.failNext('dependencies', 'ambiguous-write');
    expect((await w.run()).toLowerCase()).toContain(unread);
  });
  it('[QJN-17] a cut emoji is well formed and stable', async () => {
    const w = queueWorld({ board: [red(1, [], { title: `${'x'.repeat(76)}😀xxx` })] });
    const body = await w.run();
    expect(body).toContain(idle);
    expect(body.isWellFormed()).toBe(true);
    await w.run();
    expect(writes(w)).toHaveLength(1);
  });
  it('[QJN-18] shows all P0 waits and sorts priority before age', async () => {
    const board = Array.from({ length: 11 }, (_, i) => red(i + 1, ['priority:P0']));
    const body = await queueWorld({ board: [...board, red(13), red(12, ['priority:P1'])] }).run();
    expect(body.match(/- P0 /gu)).toHaveLength(11);
    expect(body).toMatch(/^2 more\.$/mu);
    const other = await queueWorld({
      board: [red(), red(2, ['priority:P1']), red(3, ['priority:hotfix']), red(4, ['priority:P1'])],
    }).run();
    expect(other.match(/\[#\d+\]/gu)).toEqual(['[#3]', '[#2]', '[#4]', '[#1]']);
  });
  it('[QJN-19] mirrors the decision rule of the pick', async () => {
    const listed = async (stage: string, labels: readonly string[], reason: string) => {
      const w = queueWorld({
        board: [blocked(stage)],
        blockers: { 1: [{ ...block, labels }] },
        comments: { 1: pair(1, reason, 'a', 6) },
      });
      return (await w.run()).includes(idle);
    };
    expect(await listed('red', [], 'stopped')).toBe(false);
    expect(await listed('red-review', [], 'stopped')).toBe(false);
    expect(await listed('red-review', decision.labels, 'stopped')).toBe(false);
    expect(await listed('red', decision.labels, 'blocked')).toBe(false);
    expect(await listed('red', decision.labels, 'stopped')).toBe(true);
    const stale = when(9, 5, 'RELEASED stage=red worker=a lease-until=none reason=waiting run=B');
    const w = queueWorld({
      board: [blocked('red')],
      blockers: { 1: [decision] },
      comments: { 1: [...pair(1, 'blocked', 'a', 6), stale] },
    });
    expect(await w.run()).not.toContain(idle);
  });
  it('[QJN-20] the latest decision label releases a wait and must be known', async () => {
    for (const age of [1, 5]) {
      const w = queueWorld({
        board: [blocked('red')],
        blockers: { 1: [agreed] },
        labelTimes: { ...times(72), 8: { ...agreement(72), 'decided-by:models': label(age) } },
        issues: [sampleIssue({ number: 8 })],
      });
      expect((await w.run()).includes(idle)).toBe(age === 5);
    }
    const w = queueWorld({
      board: [blocked('red')],
      blockers: { 1: [agreed] },
      issues: [sampleIssue({ number: 8 })],
    });
    expect((await w.run()).toLowerCase()).toContain(unread);
  });
  it('[QJN-21] a changed blocker on the board invalidates a cached hold', async () => {
    const item = blocked('red-review');
    const w = queueWorld({
      board: [item, boardIssue(8, decision.labels)],
      blockers: { 1: [decision] },
    });
    await w.run();
    const n = () => w.tracker.calls.filter((c) => c.method === 'dependencies').length;
    const count = n();
    w.kit.board.issues = [item, boardIssue(8, agreed.labels)];
    await w.run();
    expect(n()).toBeGreaterThan(count);
    w.kit.board.issues = [item];
    await w.run();
    expect(n()).toBeGreaterThan(count + 1);
  });
  it('[QJN-22] missing blockers are unread', async () => {
    expect((await queueWorld({ board: [blocked('red')] }).run()).toLowerCase()).toContain(
      `${unread}: #1`,
    );
  });
  it('[QJN-23] drops have one line and no idle duplicate', async () => {
    const body = await queueWorld({ comments: { 1: drops(5) } }).run();
    expect(body).toContain(dropped);
    expect(body).toContain(
      `5 runs ended with no result, the last with "blocked", since ${minute(2.9)}`,
    );
    expect(body.match(/\[#1\]/gu)).toHaveLength(1);
    expect(await queueWorld({ comments: { 1: drops(4) } }).run()).not.toContain(dropped);
  });
  it('[QJN-24] a silent machine survives rotation until its next start', async () => {
    const issues = [
      { ...log, state: 'closed' as const },
      sampleIssue({ number: 90, labels: [SWEEP] }),
      sampleIssue({ number: 91, labels: [SWEEP] }),
    ];
    const base = { issues, closedAt: { [LOG]: ago(1) }, board: [] };
    expect(await queueWorld({ ...base, comments: active.comments }).run()).toContain(silent);
    expect(
      await queueWorld({
        ...base,
        comments: { ...active.comments, 90: [start(0, 'mac', ago(0), 9)] },
      }).run(),
    ).not.toContain(silent);
  });
  it('[QJN-25] if any sweep log fails no machine is named', async () => {
    const w = queueWorld({
      board: [],
      issues: [log, sampleIssue({ number: 77, labels: [SWEEP] })],
      comments: { [LOG]: [start(3)], 77: [start(3, 'second')] },
    });
    w.tracker.failNext('comments', 'ambiguous-write');
    const body = await w.run();
    expect(body.toLowerCase()).toContain(unread);
    expect(body).not.toContain('gave its last sign');
  });
  it('[QJN-26] an owner wait removes the cached facts', async () => {
    const w = queueWorld();
    await w.run();
    w.kit.board.issues = [red(1, ['wait:owner'])];
    await w.run();
    const count = reads(w);
    w.kit.board.issues = [red()];
    await w.run();
    expect(reads(w)).toBeGreaterThan(count);
  });
  it('[QJN-27] matching update times do not share reasons', async () => {
    const w = queueWorld({ board: [red(), red(2, ['kind:person-built'])] });
    await w.run();
    const body = await w.run();
    expect(body).toContain(`Issue 1: red, waits since ${minute(6)}; no reason known`);
    expect(body).toContain(`Issue 2: red, waits since ${minute(6)}; a person builds it`);
  });
  it('[QJN-28] direct pass comments guard a dropped-run notice', async () => {
    const w = queueWorld({ comments: { 1: drops(5) } });
    expect(await w.run()).toContain(dropped);
    expect(w.tracker.calls.some((c) => c.method === 'comments')).toBe(true);
  });
  it('[QJN-29] only review-ready work blocked for over a day gets a line', async () => {
    for (const stage of [
      'code-review',
      'merge',
      'red',
      'red-review',
      'plan-review',
      'green',
      'plan',
      'decide',
    ]) {
      for (const age of [24, 24 + 1 / 60, 72]) {
        const body = await queueWorld({
          board: [blocked(stage)],
          blockers: { 1: [block] },
          labelTimes: { 1: { [`stage:${stage}`]: label(age) } },
        }).run();
        expect(body.includes('behind #8')).toBe(
          age > 24 && ['code-review', 'merge'].includes(stage),
        );
      }
    }
  });
  it('[QJN-30] closed and agreed blockers are omitted and restart the 24-hour wait', async () => {
    const body = await queueWorld({
      board: [blocked('merge')],
      blockers: { 1: [block, { ...closed(2), number: 9 }] },
      labelTimes: { 1: { 'stage:merge': label(72) } },
    }).run();
    expect(body).not.toContain(idle);
    const another = await queueWorld({
      board: [blocked('merge')],
      blockers: { 1: [agreed, { ...closed(6), number: 9 }] },
      labelTimes: { 1: { 'stage:merge': label(72) }, 8: agreement(72) },
      issues: [sampleIssue({ number: 8 })],
    }).run();
    expect(another).toContain('no reason known');
    expect(another).not.toContain('behind');
  });
  it('[QJN-31] a stale release cannot end another run’s renewed claim', async () => {
    const live = {
      ...when(9, 8, `CLAIM stage=red worker=a lease-until=${ago(-0.2)} run=A`),
      updatedAt: ago(0.1),
    };
    const stale = when(10, 5, 'RELEASED stage=red worker=a lease-until=none reason=waiting run=B');
    const body = await queueWorld({ comments: { 1: [live, stale] } }).run();
    expect(body).not.toContain(idle);
    expect(body.toLowerCase()).not.toContain(unread);
  });
  it('[QJN-32] a missing lease or conflicting stages are unread', async () => {
    const claim = when(2, 0.2, 'CLAIM stage=red worker=a');
    for (const world of [
      queueWorld({ comments: { 1: [claim] } }),
      queueWorld({ board: [red(1, ['stage:green'])] }),
      ...['stage:plan', 'stage:unknown'].flatMap((stage) => [
        queueWorld({ board: [red(1, [stage])] }),
        queueWorld({ board: [boardIssue(1, [stage, 'stage:red'])] }),
      ]),
    ]) {
      const body = await world.run();
      expect(body.toLowerCase()).toContain(`${unread}: #1`);
      expect(body).not.toContain('no reason known');
    }
    const ignored = await queueWorld({ comments: { 1: [{ ...claim, trusted: false }] } }).run();
    expect(ignored).toContain('no reason known');
  });
  it('[QJN-33] a batch member waits intentionally', async () => {
    expect(await queueWorld({ board: [red(1, ['wait:batch'])] }).run()).not.toContain(idle);
  });
  it('[QJN-34] excludes parked P3 work except for blockers', async () => {
    const body = await queueWorld({
      board: [red(1, ['priority:P3']), red(2, ['priority:P3'], { blocking: 1 })],
    }).run();
    expect(body).not.toContain('[#1]');
    expect(body).toContain('[#2]');
  });
});
