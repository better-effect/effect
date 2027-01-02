import { describe, expect, it } from '@rstest/core';
import { fakeClock } from '@better-effect/kernel';
import type { Blocker, BoardIssue, TrackerComment } from '@better-effect/zf-model';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeLog,
  fakeTracker,
  sampleIssue,
} from '@better-effect/zf-testkit';
import { labelCatalog } from '@better-effect/zf-process-rules';
import type { IntakePolicy } from '../src/classify-issues.ts';
import { LEFT_MAX, unblockPass } from '../src/unblock-pass.ts';
import { boardIssue, boardKit, boardPull, kitBoard, value } from '@better-effect/zf-jobs/testkit';

interface Seed {
  readonly labels: readonly string[];
  readonly by?: readonly number[];
  readonly pull?: boolean;
  readonly body?: string;
  readonly title?: string;
}
type Seeds = Readonly<Record<number, Seed>>;

const P1 = ['priority:P1'];
const P2 = ['priority:P2'];
const GREEN = ['stage:green', 'priority:P0'];

function world(
  seeds: Seeds,
  over: {
    readonly fresh?: Seeds;
    readonly refs?: readonly string[];
    readonly comments?: Readonly<Record<number, readonly TrackerComment[]>>;
  } = {},
) {
  const rows = Object.entries(seeds).map(([key, seed]) => ({ number: Number(key), ...seed }));
  const blockersOf = (by: readonly number[]): readonly Blocker[] =>
    by.map((number) => ({ number, open: true, labels: seeds[number]?.labels ?? [] }));
  const issues: readonly BoardIssue[] = rows.map(({ number, labels, by, body, title }) =>
    boardIssue(number, labels, {
      blockedBy: by?.length ?? 0,
      body: body ?? '',
      ...(title === undefined ? {} : { title }),
    }),
  );
  const kit = boardKit(issues);
  kit.pulls = rows.flatMap(({ number, pull }) =>
    pull === true ? [boardPull(number + 10_000, number)] : [],
  );
  kit.claimRefs = over.refs ?? [];
  for (const { number, by } of rows) kit.blockers.set(number, blockersOf(by ?? []));
  const fresh = Object.entries({ ...seeds, ...over.fresh });
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: fresh.map(([key, { labels, body, title }]) =>
        sampleIssue({
          number: Number(key),
          labels,
          body: body ?? '',
          title: title ?? `Issue ${key}`,
        }),
      ),
      blockers: Object.fromEntries(fresh.map(([key, { by }]) => [key, blockersOf(by ?? [])])),
      ...(over.comments === undefined ? {} : { comments: over.comments }),
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  const log = fakeLog();
  const told = (name: string) =>
    log.events.filter(({ event }) => event === name).map(({ detail }) => detail);
  return {
    kit,
    tracker,
    told,
    pass: async (perPass = 5, policy?: IntakePolicy) =>
      value(
        unblockPass({ tracker, log, board: kitBoard(kit) }, { now: SAMPLE_TIME, perPass, policy }),
      ),
    writes: () =>
      tracker.calls
        .filter(({ method }) => method === 'addLabel')
        .map(({ args }) => [args[0], args[1]]),
  };
}

function marker(body: string): TrackerComment {
  return {
    id: 1,
    url: 'https://github.com/octo/repo/issues/1#issuecomment-1',
    author: 'octo',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    body,
    trusted: true,
  };
}

function waitingFor(root: number, from: number, count: number): Seeds {
  return Object.fromEntries(
    Array.from({ length: count }, (_, at) => [
      from + at,
      { labels: GREEN, by: [root], pull: true },
    ]),
  );
}

const PLAN = 'stage:plan';

describe('unblock pass: unit tests generated from this BDD description: Given a board on which issues with an open PR wait for other issues, When the director runs one unblock pass, Then it gives only the label stage:plan to the root blockers with no stage, the root that holds back the most issues with a PR first and ahead of a higher priority, over all links of a chain and at most perPass in one pass, it leaves each root that needs a model or a person and says why, it writes nothing when a fresh read does not agree, and a tracker error stops the pass', () => {
  it('requires catalog-valid labels on every new root before staging during a stall', async () => {
    const valid = ['priority:P2', 'type:fix', 'from:person', 'scope:one'];
    const catalog = labelCatalog(
      [...valid, 'type:feat', 'from:audit', 'priority:P3']
        .map(
          (name) =>
            `| ${name} | triage | 123abc | Test | ${name.startsWith('scope:') ? 'one/' : '-'} |`,
        )
        .join('\n'),
    );
    const seeds = Object.fromEntries(
      ['type:feat', 'from:audit', 'priority:P3', 'scope:unknown'].map((extra, i) => [
        100 + i,
        { labels: [...valid, extra] },
      ]),
    );
    const w = world({
      ...seeds,
      104: { labels: valid, title: 'fix(one): example' },
      ...waitingFor(100, 1, 1),
      ...waitingFor(101, 2, 1),
      ...waitingFor(102, 3, 1),
      ...waitingFor(103, 4, 1),
      ...waitingFor(104, 5, 1),
    });
    await w.pass(5, { start: 0, catalog });
    expect(w.writes()).toEqual([[104, PLAN]]);
    expect(w.told('unblock-pass')).toMatchObject([{ reasons: { classification: 4 } }]);
  });
  it('[UBP-01] a replay of the watched stall: the root behind a chain of 17 goes first, a P2 root that holds back more goes before a P1 root, and roots of a model or a person stay (valid)', async () => {
    const w = world({
      100: { labels: GREEN, by: [200], pull: true },
      ...waitingFor(100, 101, 15),
      116: { labels: ['stage:red', 'priority:P1'], by: [200], pull: true },
      ...waitingFor(201, 120, 4),
      ...waitingFor(202, 130, 3),
      ...waitingFor(203, 140, 1),
      150: { labels: GREEN, by: [204], pull: true },
      160: { labels: GREEN, by: [205], pull: true },
      200: { labels: P1 },
      201: { labels: [] },
      202: { labels: P2 },
      203: { labels: P1 },
      204: { labels: ['priority:P2', 'wait:owner'] },
      205: { labels: ['kind:decision', 'stage:decide'] },
      300: { labels: ['priority:P0'] },
    });
    expect(await w.pass()).toBe('done');
    expect(w.writes()).toStrictEqual([
      [200, PLAN],
      [202, PLAN],
      [203, PLAN],
    ]);
    expect(w.told('unblock-take')).toStrictEqual([
      { issue: 200, holds: 17 },
      { issue: 202, holds: 3 },
      { issue: 203, holds: 1 },
    ]);
    expect(w.told('unblock-pass')).toStrictEqual([
      {
        roots: 6,
        taken: 3,
        reasons: { 'no-priority': 1, 'wait-owner': 1, 'open-decision': 1 },
        left: [
          { issue: 201, why: 'no-priority' },
          { issue: 204, why: 'wait-owner' },
          { issue: 205, why: 'open-decision' },
        ],
      },
    ]);
    expect(w.tracker.calls.some(({ method }) => method === 'removeLabel')).toBe(false);
  });

  it('[UBP-02] an issue with no stage that waits itself is a link, and only the issue at the end of the chain is taken (valid)', async () => {
    const w = world({
      1: { labels: GREEN, by: [2], pull: true },
      2: { labels: P1, by: [3] },
      3: { labels: P2 },
    });
    await w.pass();
    expect(w.writes()).toStrictEqual([[3, PLAN]]);
  });

  it('[UBP-03] a pass takes at most perPass issues, and the next pass takes the next ones (valid)', async () => {
    const w = world({
      ...waitingFor(20, 1, 3),
      ...waitingFor(21, 4, 2),
      ...waitingFor(22, 6, 1),
      20: { labels: P2 },
      21: { labels: P2 },
      22: { labels: P2 },
    });
    await w.pass(2);
    expect(w.writes().map(([issue]) => issue)).toStrictEqual([20, 21]);
    expect(w.told('unblock-pass')).toMatchObject([
      { taken: 2, left: [{ issue: 22, why: 'pass-full' }] },
    ]);
  });

  it('[UBP-20] a perPass of 0 is no cap: one pass takes every root (exceptional)', async () => {
    const roots = Array.from({ length: 12 }, (_, at) => 20 + at);
    const w = world({
      ...Object.fromEntries(
        roots.map((root, at) => [100 + at, { labels: GREEN, by: [root], pull: true }]),
      ),
      ...Object.fromEntries(roots.map((root) => [root, { labels: P2 }])),
    });
    await w.pass(0);
    expect(w.writes()).toHaveLength(12);
    expect(w.told('unblock-pass')).toMatchObject([{ taken: 12, left: [] }]);
  });

  it('[UBP-04] a root with a claim, an own PR, release work, a person who builds it or an excluded label gets no write, and a root that blocks no issue with a PR is not seen (invalid)', async () => {
    const w = world(
      {
        ...Object.fromEntries(
          [20, 21, 22, 23, 24].map((root, at) => [
            at + 1,
            { labels: GREEN, by: [root], pull: true },
          ]),
        ),
        9: { labels: GREEN, by: [25] },
        20: { labels: P1 },
        21: { labels: P1, pull: true },
        22: { labels: P1, body: 'This is release work.' },
        23: { labels: P1, body: 'A person builds this.' },
        24: { labels: ['priority:P1', 'epic'] },
        25: { labels: P1 },
      },
      { refs: ['claim/plan-20'] },
    );
    await w.pass();
    expect(w.writes()).toStrictEqual([]);
    expect(w.told('unblock-pass')).toMatchObject([
      {
        taken: 0,
        reasons: {
          'claim-ref': 1,
          'open-pr': 1,
          'body-says-kind': 1,
          'body-says-person': 1,
          'excluded-kind': 1,
        },
      },
    ]);
  });

  it('[UBP-05] a fresh read with a stage, a new open dependency or a stage marker in the comments stops the write (invalid)', async () => {
    const w = world(
      {
        ...waitingFor(20, 1, 1),
        ...waitingFor(21, 2, 1),
        ...waitingFor(22, 3, 1),
        20: { labels: P1 },
        21: { labels: P1 },
        22: { labels: P1 },
      },
      {
        fresh: {
          20: { labels: ['priority:P1', 'stage:red'] },
          21: { labels: P1, by: [1] },
        },
        comments: { 22: [marker('PLAN READY round=1 planner=octo/mbp/w1 model=claude-opus-5-6')] },
      },
    );
    await w.pass();
    expect(w.writes()).toStrictEqual([]);
    expect(w.told('unblock-pass')).toMatchObject([
      { reasons: { changed: 1, 'open-dependency': 1, 'stage-history': 1 } },
    ]);
  });

  it('[UBP-21] an event issue with no kind label stays out by its title on the board, and by a new title in the fresh read (invalid)', async () => {
    const event = 'event: the workflow CI finishes on the current head of PR #4952';
    const w = world(
      {
        ...waitingFor(20, 1, 1),
        ...waitingFor(21, 2, 1),
        ...waitingFor(22, 3, 1),
        20: { labels: P1, title: event },
        21: { labels: P1 },
        22: { labels: P1, title: 'fix: the event: prefix' },
      },
      { fresh: { 21: { labels: P1, title: event } } },
    );
    await w.pass();
    expect(w.writes()).toStrictEqual([[22, PLAN]]);
    expect(w.told('unblock-pass')).toStrictEqual([
      {
        roots: 3,
        taken: 1,
        reasons: { changed: 1, 'excluded-kind': 1 },
        left: [
          { issue: 21, why: 'changed' },
          { issue: 20, why: 'excluded-kind' },
        ],
      },
    ]);
  });

  it('[UBP-06] a failed write stops the pass with one event, and no later root is touched (exceptional)', async () => {
    const w = world({
      ...waitingFor(20, 1, 2),
      ...waitingFor(21, 3, 1),
      20: { labels: P1 },
      21: { labels: P1 },
    });
    w.tracker.failNext('addLabel', 'outage');
    expect(await w.pass()).toBe('done');
    expect(w.told('intake-take-failed')).toHaveLength(1);
    expect(w.told('unblock-take')).toStrictEqual([]);
    expect(w.told('unblock-pass')).toMatchObject([
      { taken: 0, reasons: { 'write-failed': 1, 'pass-stopped': 1 } },
    ]);
    expect(w.tracker.calls.some(({ args }) => args[0] === 21)).toBe(false);
  });

  it('[UBP-07] a failed board read says so, a blocker that is not on the board is named, and the list of the left roots is cut while the counts are not (exceptional)', async () => {
    const unread = world({});
    unread.kit.failure = 'HTTP 502';
    expect(await unread.pass()).toBe('unread');
    expect(unread.told('unblock-pass')).toStrictEqual([
      { roots: 0, taken: 0, reasons: {}, left: [], why: 'board-unread' },
    ]);
    const count = LEFT_MAX + 2;
    const w = world(
      Object.fromEntries(
        Array.from({ length: count }, (_, at) => [
          at + 1,
          { labels: GREEN, by: [500 + at], pull: true },
        ]),
      ),
    );
    await w.pass();
    const [told] = w.told('unblock-pass');
    expect(told).toMatchObject({ roots: count, reasons: { 'not-on-board': count } });
    expect(told).toHaveProperty('left.length', LEFT_MAX);
  });
});
