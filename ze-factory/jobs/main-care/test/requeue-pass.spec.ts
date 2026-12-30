import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { mainCareJob } from '../src/job.ts';
import {
  CAUSE,
  MERGED_AT,
  REMOVED_AT,
  approvedPull,
  callsOf,
  commentOf,
  ejected,
  groupRun,
  issueOf,
  linkText,
  postedIn,
  queueEvent,
  sha,
  value,
  verdictText,
  waitingKit,
  waitingSeed,
} from './support/main-care-rig.ts';
import { HVQ_206_LOG } from './fixtures/queue-logs.ts';
import type { MainCareKit, RigOver, World } from './support/main-care-rig.ts';

const GATE_LOG = [
  '##[group]❌ > nx run tools:jscpd',
  ' - src/own.ts [5:1 - 13:4]',
  '##[endgroup]',
].join('\n');
const QUIET = 'no failed queue run';
const ONE = { pr: 70, issue: 7 };
const TWO = { pr: 90, issue: 9 };
const MARKER = 'QUEUE RETRY the repair of #5 is on main';
const ONCE = `${QUIET}; queued 1 again after #5`;

const pass = async (rig: MainCareKit, mayGoOn = rig.pass.mayGoOn): Promise<string> => {
  const plan = await value(mainCareJob.prepare(rig.ports, { ...rig.pass, mayGoOn }));
  return plan.kind === 'done' ? plan.summary : plan.kind;
};

const queuedIn = (rig: MainCareKit): readonly unknown[] => callsOf(rig.tracker, 'queuePull');

const writesIn = (rig: MainCareKit): number =>
  queuedIn(rig).length + callsOf(rig.tracker, 'enqueuePull').length + postedIn(rig.tracker).length;

const run = async (world: World, over: RigOver = {}): Promise<[MainCareKit, string]> => {
  const rig = waitingKit(world, over);
  return [rig, await pass(rig)];
};

const ran = async (world: World, over: RigOver = {}): Promise<[string, number]> => {
  const [rig, said] = await run(world, over);
  return [said, writesIn(rig)];
};

const causeAs = (world: World, cause: ReturnType<typeof issueOf>, merged = true): World => ({
  ...world,
  seed: {
    ...world.seed,
    issues: [cause, ...world.seed.issues.filter(({ number }) => number !== CAUSE)],
    pulls: merged ? world.seed.pulls : world.seed.pulls.filter(({ number }) => number !== 50),
  },
});

describe('the queue of a repaired pull request: unit tests generated from this BDD description: Given a repaired cause and linked pull requests in merge, When the job runs, Then each one that meets all conditions is queued again, once', () => {
  it('[RQS-01] a closed cause with a merged pull request queues the linked pull requests by priority, then the older number (valid)', async () => {
    const world = waitingSeed([{ pr: 80, issue: 8 }, { ...TWO, priority: 'priority:P1' }, ONE]);
    const [rig, said] = await run(world);
    expect(said).toBe(`${QUIET}; queued 3 again after #5`);
    expect(queuedIn(rig)).toStrictEqual([
      [90, sha(90)],
      [70, sha(70)],
      [80, sha(80)],
    ]);
    expect(callsOf(rig.tracker, 'enqueuePull')).toStrictEqual([]);
    expect(rig.tracker.commentsOf(7).at(-1)?.body).toBe(MARKER);
    expect(rig.tracker.commentsOf(9).at(-1)?.body).toBe(MARKER);
    expect(postedIn(rig.tracker)).toHaveLength(3);
    expect(callsOf(rig.tracker, 'endedPullOf')).toStrictEqual([['issue-5']]);
    expect(rig.fetches).toStrictEqual(['origin']);
    expect(rig.ranges[0]).toBe(`origin/main...${sha(90)}`);
    expect(new Set(rig.clones)).toStrictEqual(new Set([SAMPLE_MAIN_CLONE]));

    const noCi = waitingKit(waitingSeed([ONE]), {
      noCi: true,
      runs: [
        { id: 1, pull: 1, baseSha: sha(1), headSha: sha(2), state: 'failed', startedAt: MERGED_AT },
      ],
    });
    expect(await pass(noCi)).toBe(
      'the tracker has no CI runs, so no log was read; queued 1 again after #5',
    );
  });

  it('[RQS-02] a second pass, and a pass with no store, queue nothing again (valid)', async () => {
    const [rig] = await run(waitingSeed([ONE]));
    const done = writesIn(rig);
    expect(await pass(rig)).toBe(QUIET);
    rig.kit.stored.value = undefined;
    expect(await pass(rig)).toBe(QUIET);
    expect(writesIn(rig)).toBe(done);
    expect(queuedIn(rig)).toHaveLength(1);
  });

  it('[RQS-03] an open cause and a cause that closed with no merged pull request queue nothing (invalid)', async () => {
    const world = waitingSeed([ONE]);
    expect(await ran(causeAs(world, issueOf(CAUSE)))).toStrictEqual([QUIET, 0]);
    const unmerged = `${QUIET}; 1 with a cause closed with no merged pull request`;
    const closed = causeAs(world, issueOf(CAUSE, { state: 'closed' }), false);
    expect(await ran(closed)).toStrictEqual([unmerged, 0]);
    const dropped = approvedPull(50, { branch: 'issue-5', state: 'closed' });
    expect(
      await ran({
        ...closed,
        seed: { ...closed.seed, pulls: [...closed.seed.pulls, dropped] },
      }),
    ).toStrictEqual([unmerged, 0]);
  });

  it('[RQS-04] no entry after queuePull gives one enqueuePull for the same head (valid)', async () => {
    const [rig, said] = await run(waitingSeed([ONE]), { autoOnly: true });
    expect(said).toBe(ONCE);
    expect(callsOf(rig.tracker, 'enqueuePull')).toStrictEqual([[70, sha(70)]]);
    expect(rig.tracker.commentsOf(7).at(-1)?.body).toBe(MARKER);

    const refused = waitingKit(waitingSeed([ONE]), { autoOnly: true });
    refused.tracker.failNext('enqueuePull', 'invalid-transition');
    expect(await pass(refused)).toBe(`${QUIET}; 1 refused by the queue`);
    expect(postedIn(refused.tracker)).toStrictEqual([]);

    const late = waitingKit(waitingSeed([ONE]), { autoOnly: true });
    late.tracker.before('enqueuePull', () => {
      late.queues[70] = { ...ejected(70), entry: 'QUEUED' };
    });
    late.tracker.failNext('enqueuePull', 'outage');
    expect(await pass(late)).toBe(ONCE);

    const slow = waitingKit(waitingSeed([ONE]), { autoOnly: true });
    const { enqueuePull } = slow.tracker;
    const ports = { ...slow.ports, tracker: { ...slow.ports.tracker, enqueuePull } };
    expect(await pass({ ...slow, ports })).toBe(ONCE);
    expect(slow.tracker.commentsOf(7).at(-1)?.body).toBe(MARKER);
  });

  it('[RQS-05] a cut after queuePull queues nothing again and posts no second marker (exceptional)', async () => {
    const rig = waitingKit(waitingSeed([ONE]));
    rig.tracker.failNext('postComment', 'outage');
    expect(await pass(rig)).toBe(ONCE);
    expect(await pass(rig)).toBe(QUIET);
    expect(queuedIn(rig)).toHaveLength(1);
    expect(postedIn(rig.tracker)).toHaveLength(1);

    const cut = waitingKit(waitingSeed([ONE]));
    cut.tracker.before('queuePull', () => {
      cut.tracker.failNext('queueState', 'outage');
    });
    expect(await pass(cut)).toBe(`${QUIET}; 1 not read`);
    expect(await pass(cut)).toBe(QUIET);
    expect(queuedIn(cut)).toHaveLength(1);
    expect(postedIn(cut.tracker)).toStrictEqual([]);
  });

  it('[RQS-06] a failed read of the threads leaves this pull request out, and the next one goes on (exceptional)', async () => {
    const rig = waitingKit(waitingSeed([ONE, TWO]));
    rig.tracker.failNext('unresolvedThreads', 'outage');
    expect(await pass(rig)).toBe(`${ONCE}; 1 not read`);
    expect(queuedIn(rig)).toStrictEqual([[90, sha(90)]]);
  });

  it('[RQS-07] with no block or an empty personMerges nothing is queued, and the summary says why (invalid)', async () => {
    const why = `${QUIET}; 2 not queued: no jobOptions.main-care.personMerges`;
    expect(await ran(waitingSeed([ONE, TWO]), { options: undefined })).toStrictEqual([why, 0]);
    expect(
      await ran(waitingSeed([ONE, TWO]), {
        options: { personMerges: [] },
      }),
    ).toStrictEqual([why, 0]);
    expect(
      await ran(waitingSeed([ONE, TWO]), {
        options: { personMerges: '^ai-sdlc/' },
      }),
    ).toStrictEqual([why, 0]);
    expect(await ran(waitingSeed([]), { options: undefined })).toStrictEqual([QUIET, 0]);
  });

  it('[RQS-08] a time that is over after the first pull request leaves the second one (exceptional)', async () => {
    const rig = waitingKit(waitingSeed([ONE, TWO]));
    expect(await pass(rig, () => queuedIn(rig).length === 0)).toBe(ONCE);
    expect(queuedIn(rig)).toStrictEqual([[70, sha(70)]]);
    expect(await pass(rig)).toBe(ONCE);
    expect(queuedIn(rig)).toStrictEqual([
      [70, sha(70)],
      [90, sha(90)],
    ]);
  });

  it('[RQS-09] with no right queue-again nothing is queued and no marker is posted, and the summary counts the ready ones (invalid)', async () => {
    expect(await ran(waitingSeed([ONE, TWO]), { rights: ['file-p0'] })).toStrictEqual([
      `${QUIET}; 2 ready after #5, no right queue-again`,
      0,
    ]);
  });

  it('[RQS-10] a queuePull that fails counts as queued only when the queue holds the head, and the next one goes on (valid, exceptional)', async () => {
    const there = waitingKit(waitingSeed([ONE]));
    there.tracker.before('queuePull', () => {
      there.queues[70] = { ...ejected(70), entry: 'QUEUED' };
    });
    there.tracker.failNext('queuePull', 'invalid-transition');
    expect(await pass(there)).toBe(ONCE);
    expect(there.tracker.commentsOf(7).at(-1)?.body).toBe(MARKER);

    const moved = waitingKit(waitingSeed([ONE]));
    moved.tracker.before('queuePull', () => {
      moved.queues[70] = { ...ejected(70), headSha: sha(71), entry: 'QUEUED' };
    });
    moved.tracker.failNext('queuePull', 'invalid-transition');
    expect(await pass(moved)).toBe(`${QUIET}; 1 refused by the queue`);
    expect(postedIn(moved.tracker)).toStrictEqual([]);

    const rig = waitingKit(waitingSeed([ONE, TWO]));
    rig.tracker.failNext('queuePull', 'invalid-transition');
    expect(await pass(rig)).toBe(`${ONCE}; 1 refused by the queue`);
    expect(callsOf(rig.tracker, 'enqueuePull')).toStrictEqual([]);
    expect(rig.tracker.commentsOf(9).at(-1)?.body).toBe(MARKER);
  });

  it('[RQS-11] each read before a write is fresh: the issue, its labels and markers, the claim, the pull request and its head (invalid)', async () => {
    const skipped = `${QUIET}; 1 not ready`;
    const world = waitingSeed([ONE]);
    const held = (...labels: readonly string[]): World => ({
      ...world,
      seed: {
        ...world.seed,
        issues: [issueOf(CAUSE, { state: 'closed' }), issueOf(7, { labels })],
      },
    });
    expect(await ran(held('stage:green'))).toStrictEqual([skipped, 0]);
    expect(await ran(held('stage:merge', 'wait:owner'))).toStrictEqual([skipped, 0]);
    expect(await ran(held('stage:merge', 'stage:green'))).toStrictEqual([skipped, 0]);
    expect(
      await ran(world, {
        seed: { refs: ['refs/heads/claim/merge-7'] },
      }),
    ).toStrictEqual([skipped, 0]);
    expect(await ran(held('stage:merge', 'kind:person-built'))).toStrictEqual([skipped, 0]);
    const closed = issueOf(7, { state: 'closed', labels: ['stage:merge'] });
    expect(
      await ran({
        ...world,
        seed: { ...world.seed, issues: [issueOf(CAUSE, { state: 'closed' }), closed] },
      }),
    ).toStrictEqual([skipped, 0]);
    for (const over of [{ draft: true }, { state: 'closed' }, { trusted: false }] as const) {
      const left = approvedPull(70, { branch: 'issue-7', ...over });
      expect(await ran(world, { seed: { pulls: [...world.seed.pulls, left] } })).toStrictEqual([
        skipped,
        0,
      ]);
    }
    const asked = commentOf(8, 'NEEDS-HUMAN hold: look at it', true, isoOf(Date.parse(MERGED_AT)));
    const later = { ...asked, createdAt: isoOf(Date.parse(MERGED_AT) + 2 * 3_600_000) };
    expect(
      await ran(world, {
        seed: {
          comments: { ...world.seed.comments, 7: [commentOf(7, verdictText(sha(70))), later] },
        },
      }),
    ).toStrictEqual([skipped, 0]);
    const pushed = approvedPull(70, { branch: 'issue-7', headSha: sha(71) });
    expect(
      await ran(world, {
        seed: { pulls: [...world.seed.pulls, pushed] },
      }),
    ).toStrictEqual([skipped, 0]);
    const now = Date.parse(MERGED_AT) + 2 * 3_600_000;
    const claim = `CLAIM worker=cloud/w-1 stage=green lease-until=${isoOf(now + 60_000)} run=r1`;
    const claimed = commentOf(8, claim, true, isoOf(now - 60_000));
    expect(
      await ran(world, {
        seed: {
          comments: { ...world.seed.comments, 7: [commentOf(7, verdictText(sha(70))), claimed] },
        },
      }),
    ).toStrictEqual([skipped, 0]);
    expect(await ran(held('stage:merge', 'epic'))).toStrictEqual([skipped, 0]);
    const blockers = { 7: [{ number: 8, open: true, labels: ['priority:P0'] }] };
    expect(await ran(world, { seed: { blockers } })).toStrictEqual([skipped, 0]);
    expect(await ran(world, { seed: { threads: { 70: 1 } } })).toStrictEqual([skipped, 0]);
    expect(
      await ran(world, {
        seed: { decisions: { 70: 'CHANGES_REQUESTED' } },
      }),
    ).toStrictEqual([skipped, 0]);
  });

  it('[RQS-12] a path of a person, a missing head and a head that is no sha are counted and not queued (invalid, exceptional)', async () => {
    const world = waitingSeed([ONE]);
    expect(
      await ran(world, {
        files: { 70: ['ai-sdlc/x.md'] },
      }),
    ).toStrictEqual([`${QUIET}; 1 for a person`, 0]);
    expect(await ran(world, { missingHeads: [sha(70)] })).toStrictEqual([
      `${QUIET}; 1 not read`,
      0,
    ]);
    const odd = approvedPull(70, { branch: 'issue-7', headSha: '--output=x' });
    const moved = { ...ejected(70), headSha: '--output=x' };
    const [rig, said] = await run(world, {
      seed: {
        pulls: [...world.seed.pulls, odd],
        queues: { 70: moved },
        comments: {
          ...world.seed.comments,
          7: [commentOf(9, 'VERDICT: APPROVED\nstage=code-review sha=--output=x')],
        },
      },
    });
    expect(said).toBe(`${QUIET}; 1 not read`);
    expect(rig.ranges).toStrictEqual([]);
    expect(writesIn(rig)).toBe(0);
  });

  it('[RQS-13] an ejection that is spent, a pull request with no link and an issue that is not in merge are not counted (valid)', async () => {
    const world = waitingSeed([ONE]);
    const newer = isoOf(Date.parse(REMOVED_AT) + 60_000);
    const out = ejected(70);
    const events = [...out.events, queueEvent('added', newer), queueEvent('removed', newer)];
    expect(
      await ran(world, {
        seed: { queues: { 70: { ...out, events } } },
      }),
    ).toStrictEqual([QUIET, 0]);
    expect(
      await ran(world, {
        seed: { queues: { 70: { ...out, entry: 'QUEUED' } } },
      }),
    ).toStrictEqual([QUIET, 0]);
    expect(await ran(world, { seed: { comments: {} } })).toStrictEqual([QUIET, 0]);
    expect(
      await ran(world, {
        seed: {
          comments: { 70: [commentOf(1, linkText(CAUSE, REMOVED_AT), false)] },
        },
      }),
    ).toStrictEqual([QUIET, 0]);
    const green = waitingKit(world);
    green.kit.board.issues = world.board.issues.map((issue) => ({
      ...issue,
      labels: ['stage:green'],
    }));
    expect(await pass(green)).toBe(QUIET);
    expect(green.tracker.calls.map(({ method }) => method)).toStrictEqual(['mergeGroupRuns']);
    const addedLast = { ...out, events: [...out.events, queueEvent('added', newer)] };
    expect(await ran(world, { seed: { queues: { 70: addedLast } } })).toStrictEqual([QUIET, 0]);
    expect(await ran(world)).toStrictEqual([ONCE, 2]);
    const tie = { ...out, events: [...out.events, queueEvent('added', REMOVED_AT)] };
    expect(await ran(world, { seed: { queues: { 70: tie } } })).toStrictEqual([QUIET, 0]);
  });

  it('[RQS-14] the shared read of the comments picks the candidates, and a fresh read decides (valid, invalid)', async () => {
    const world = waitingSeed([ONE]);
    const viewed = async (shared: boolean): Promise<[string, number]> => {
      const rig = waitingKit(shared ? { ...world, seed: { ...world.seed, comments: {} } } : world);
      const { tracker } = rig.ports;
      const linked = commentOf(1, linkText(CAUSE, REMOVED_AT));
      const may: typeof tracker = {
        ...tracker,
        comments: () => async () => Promise.resolve(ok(shared ? [linked] : [])),
      };
      const ports = { ...rig.ports, tracker: { ...tracker, may } };
      const plan = await value(mainCareJob.prepare(ports, rig.pass));
      return [plan.kind === 'done' ? plan.summary : plan.kind, writesIn(rig)];
    };
    expect(await viewed(true)).toStrictEqual([QUIET, 0]);
    expect(await viewed(false)).toStrictEqual([QUIET, 0]);
    expect(await ran(world)).toStrictEqual([ONCE, 2]);
  });

  it('[RQS-16] a pull request with two causes waits for the repair of both, and its marker names both (invalid, valid)', async () => {
    const world = waitingSeed([ONE]);
    const of = async (state: 'open' | 'closed', mergedAt?: string): Promise<[string, number]> => {
      const repair = approvedPull(51, {
        branch: 'issue-6',
        state: 'merged',
        mergedAt: mergedAt ?? '',
      });
      const [rig, said] = await run({
        ...world,
        seed: {
          ...world.seed,
          issues: [...world.seed.issues, issueOf(6, { state })],
          pulls: [...world.seed.pulls, ...(mergedAt === undefined ? [] : [repair])],
          comments: { ...world.seed.comments, 70: [commentOf(3, linkText(CAUSE, REMOVED_AT, 6))] },
        },
      });
      if (writesIn(rig) > 0) {
        expect(rig.tracker.commentsOf(7).at(-1)?.body).toBe(
          'QUEUE RETRY the repair of #5, #6 is on main',
        );
      }
      return [said, writesIn(rig)];
    };
    const hour = 3_600_000;
    expect(await of('open')).toStrictEqual([QUIET, 0]);
    expect(await of('closed')).toStrictEqual([
      `${QUIET}; 1 with a cause closed with no merged pull request`,
      0,
    ]);
    const after = isoOf(Date.parse(MERGED_AT) + hour);
    expect(await of('closed', after)).toStrictEqual([`${QUIET}; queued 1 again after #5, #6`, 2]);
    const before = isoOf(Date.parse(REMOVED_AT) - 1000);
    expect(await of('closed', before)).toStrictEqual([`${QUIET}; 1 not ready`, 0]);
  });

  it('[RQS-17] a failed fetch is tried once in a pass, and the next pass tries again (exceptional)', async () => {
    const world = waitingSeed([ONE, TWO, { pr: 80, issue: 8 }]);
    const rig = waitingKit(world, { failedFetches: 1 });
    expect(await pass(rig)).toBe(`${QUIET}; 3 not read`);
    expect(rig.fetches).toHaveLength(1);
    expect(writesIn(rig)).toBe(0);
    expect(await pass(rig)).toBe(`${QUIET}; queued 3 again after #5`);
    expect(rig.fetches).toHaveLength(2);
  });

  it('[RQS-18] the queue state, the issue, its comments, the claim refs and the pull request of the shared view decide nothing (invalid)', async () => {
    const world = waitingSeed([ONE]);
    const pushed = approvedPull(70, { branch: 'issue-7', headSha: sha(71) });
    const green = [issueOf(CAUSE, { state: 'closed' }), issueOf(7, { labels: ['stage:green'] })];
    const newer = queueEvent('added', MERGED_AT);
    const events = [...ejected(70).events, newer];
    const later = commentOf(8, 'QUESTION', true, isoOf(Date.parse(MERGED_AT) + 7_200_000));
    const seeds: readonly (readonly [string, RigOver['seed']])[] = [
      [`${QUIET}; 1 not ready`, { issues: green }],
      [`${QUIET}; 1 not ready`, { refs: ['refs/heads/claim/merge-7'] }],
      [`${QUIET}; 1 not ready`, { pulls: [...world.seed.pulls, pushed] }],
      [QUIET, { queues: { 70: { ...ejected(70), events } } }],
      [
        `${QUIET}; 1 not ready`,
        { comments: { ...world.seed.comments, 7: [commentOf(7, verdictText(sha(70))), later] } },
      ],
    ];
    for (const [said, seed] of seeds) {
      const rig = waitingKit(world, { seed: seed ?? {} });
      const { tracker } = rig.ports;
      const may = waitingKit(world).ports.tracker;
      const ports = { ...rig.ports, tracker: { ...tracker, may } };
      expect(await pass({ ...rig, ports })).toBe(said);
      expect(writesIn(rig)).toBe(0);
    }
  });

  it('[RQS-19] a pull request whose link step failed is not queued in this pass, and the next pass links the second open cause (exceptional)', async () => {
    for (const call of ['queueState', 'postComment'] as const) {
      const world = waitingSeed([ONE]);
      const ejecting = groupRun(1, 70, { startedAt: isoOf(Date.parse(REMOVED_AT) - 1000) });
      const rig = waitingKit(world, {
        runs: [ejecting],
        logs: { 1: `${GATE_LOG}\n${HVQ_206_LOG}` },
        seed: {
          issues: [...world.seed.issues, issueOf(6, { title: 'tools:jscpd fails often' })],
        },
      });
      rig.tracker.failNext(call, 'outage');
      expect(await pass(rig)).toContain('no shared cause; 1 not read for a link');
      expect(queuedIn(rig)).toStrictEqual([]);
      expect(await pass(rig)).toContain('no shared cause; linked 1 to a cause');
      expect(rig.tracker.commentsOf(70).at(-1)?.body).toContain('causes on main: #5, #6.');
      expect(queuedIn(rig)).toStrictEqual([]);
    }
  });

  it('[RQS-20] a pull request whose newest failed run has no readable log waits for the next pass, and an older run or one of another pull request holds nothing (exceptional)', async () => {
    const at = (before: number) => ({ startedAt: isoOf(Date.parse(REMOVED_AT) - before) });
    const world = waitingSeed([ONE]);
    const rig = waitingKit(world, {
      runs: [groupRun(4, 99, at(2000)), groupRun(1, 70, at(1000))],
      logs: { 1: `${GATE_LOG}\n${HVQ_206_LOG}`, 4: 'no known failure' },
      seed: {
        issues: [...world.seed.issues, issueOf(6, { title: 'tools:jscpd fails often' })],
        pulls: [...world.seed.pulls, approvedPull(99)],
      },
    });
    rig.broken.add(1);
    expect(await pass(rig)).toContain('read 1 failed queue runs');
    expect(writesIn(rig)).toBe(0);
    rig.broken.delete(1);
    expect(await pass(rig)).toContain('no shared cause; linked 1 to a cause');
    expect(queuedIn(rig)).toStrictEqual([]);

    const free = waitingKit(world, {
      runs: [groupRun(2, 70, at(2000)), groupRun(1, 70, at(1000)), groupRun(3, 99, at(500))],
      logs: { 1: 'no known failure' },
    });
    for (const id of [2, 3]) free.broken.add(id);
    expect(await pass(free)).toContain('queued 1 again after #5');
  });

  it('[RQS-21] a claim whose lease ended an hour ago does not stop the job (valid)', async () => {
    const world = waitingSeed([ONE]);
    const start = Date.parse(MERGED_AT);
    const claim = `CLAIM worker=cloud/w-1 stage=merge lease-until=${isoOf(start + 3_600_000)} run=r1`;
    const comments = [
      commentOf(7, verdictText(sha(70))),
      commentOf(8, claim, true, isoOf(start + 1_800_000)),
    ];
    const seed = { comments: { ...world.seed.comments, 7: comments } };
    expect(await ran(world, { seed })).toStrictEqual([ONCE, 2]);
  });

  it('[RQS-15] two repaired causes are both named, and a pass with a failed run still queues (valid)', async () => {
    const world = waitingSeed([ONE, TWO]);
    const merged = approvedPull(51, { branch: 'issue-6', state: 'merged', mergedAt: MERGED_AT });
    const two: World = {
      ...world,
      seed: {
        ...world.seed,
        issues: [...world.seed.issues, issueOf(6, { state: 'closed' })],
        pulls: [...world.seed.pulls, merged],
        comments: { ...world.seed.comments, 90: [commentOf(3, linkText(6, REMOVED_AT))] },
      },
    };
    const [, said] = await run(two);
    expect(said).toBe(`${QUIET}; queued 2 again after #5, #6`);

    const failed = {
      id: 1,
      pull: 70,
      baseSha: sha(1),
      headSha: sha(2),
      state: 'failed',
      startedAt: MERGED_AT,
    } as const;
    const [rig, summary] = await run(waitingSeed([ONE]), { runs: [failed] });
    expect(summary).toBe(
      'read 1 failed queue runs; 1 outside their pull request; no shared cause; queued 1 again after #5',
    );
    expect(queuedIn(rig)).toHaveLength(1);
  });
});
