import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import {
  CAUSE,
  HOUR,
  MERGED_AT,
  REMOVED_AT,
  approvedPull,
  callsOf,
  commentOf,
  ejected,
  issueOf,
  linkText,
  postedIn,
  queueEvent,
  sha,
  verdictText,
  waitingKit,
  waitingSeed,
} from './support/main-care-rig.ts';
import {
  quiet,
  QUIET,
  QUIET_TWO,
  NO_RUN,
  ONE,
  TWO,
  MARKER,
  pass,
  queuedIn,
  writesIn,
  run,
  ran,
  causeAs,
  ONCE,
} from './support/requeue-rig.ts';
import type { World } from './support/main-care-rig.ts';

describe('the queue of a repaired pull request: unit tests generated from this BDD description: Given a repaired cause and linked pull requests in merge, When the job runs, Then each one that meets all conditions is queued again, once', () => {
  it('[RQS-01] a closed cause with a merged pull request queues the linked pull requests by priority, then the older number (valid)', async () => {
    const world = waitingSeed([{ pr: 80, issue: 8 }, { ...TWO, priority: 'priority:P1' }, ONE]);
    const [rig, said] = await run(world);
    expect(said).toBe(`${quiet(3)}; queued 3 again after #5`);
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
    const lookups = callsOf(rig.tracker, 'issuesWithLabel');
    const countAndRetries = 1 + world.board.pulls.length;
    expect(lookups).toHaveLength(2 * countAndRetries);
    expect(rig.ranges[0]).toBe(`origin/main...${sha(90)}`);
    expect(new Set(rig.clones)).toStrictEqual(new Set([SAMPLE_MAIN_CLONE]));

    const noCi = waitingKit(waitingSeed([ONE]), {
      noCi: true,
      runs: [
        { id: 1, pull: 1, baseSha: sha(1), headSha: sha(2), state: 'failed', startedAt: MERGED_AT },
      ],
    });
    expect(await pass(noCi)).toBe('the tracker has no CI runs, so no log was read; 1 not read');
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
    expect(await pass({ ...slow, ports })).toBe(QUIET);
    expect(queuedIn(slow)).toHaveLength(1);
    expect(postedIn(slow.tracker)).toHaveLength(1);
  });

  it('[RQS-34] a queue that shows a write late gets no second one: the local receipt is enough with no marker, and the marker with no store (exceptional)', async () => {
    const slow = waitingKit(waitingSeed([ONE]), { autoOnly: true });
    const ports = {
      ...slow.ports,
      tracker: { ...slow.ports.tracker, enqueuePull: slow.tracker.enqueuePull },
    };
    slow.tracker.failNext('postComment', 'outage');
    expect(await pass({ ...slow, ports })).toBe(ONCE);
    expect(await pass({ ...slow, ports })).toBe(QUIET);
    expect(queuedIn(slow)).toHaveLength(1);
    expect(callsOf(slow.tracker, 'enqueuePull')).toHaveLength(1);

    const other = waitingKit(waitingSeed([ONE]), { autoOnly: true });
    const late = { ...other.ports.tracker, enqueuePull: other.tracker.enqueuePull };
    const elsewhere = { ...other, ports: { ...other.ports, tracker: late } };
    expect(await pass(elsewhere)).toBe(ONCE);
    other.kit.stored.value = undefined;
    expect(await pass(elsewhere)).toBe(QUIET);
    expect(queuedIn(other)).toHaveLength(1);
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
    expect(await pass(rig)).toBe(`${QUIET_TWO}; queued 1 again after #5; 1 not read`);
    expect(queuedIn(rig)).toStrictEqual([[90, sha(90)]]);
  });

  it('[RQS-07] with no block or an empty personMerges nothing is queued, and the summary says why (invalid)', async () => {
    const why = `${QUIET_TWO}; 2 not queued: no jobOptions.main-care.personMerges`;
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
    expect(await ran(waitingSeed([]), { options: undefined })).toStrictEqual([NO_RUN, 0]);
  });

  it('[RQS-08] a time that is over after the first pull request leaves the second one (exceptional)', async () => {
    const rig = waitingKit(waitingSeed([ONE, TWO]));
    expect(await pass(rig, () => queuedIn(rig).length === 0)).toBe(
      `${QUIET_TWO}; queued 1 again after #5`,
    );
    expect(queuedIn(rig)).toStrictEqual([[70, sha(70)]]);
    expect(await pass(rig)).toBe(`${QUIET_TWO}; queued 1 again after #5`);
    expect(queuedIn(rig)).toStrictEqual([
      [70, sha(70)],
      [90, sha(90)],
    ]);
  });

  it('[RQS-09] with no right queue-again nothing is queued and no marker is posted, and the summary counts the ready ones (invalid)', async () => {
    expect(await ran(waitingSeed([ONE, TWO]), { rights: ['file-p0'] })).toStrictEqual([
      `${QUIET_TWO}; 2 ready after #5, no right queue-again`,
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
    expect(await pass(rig)).toBe(`${QUIET_TWO}; queued 1 again after #5; 1 refused by the queue`);
    expect(callsOf(rig.tracker, 'enqueuePull')).toStrictEqual([]);
    expect(rig.tracker.commentsOf(9).at(-1)?.body).toBe(MARKER);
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
    const green = waitingKit(world, { runs: [] });
    green.kit.board.issues = world.board.issues.map((issue) => ({
      ...issue,
      labels: ['stage:green'],
    }));
    expect(await pass(green)).toBe(NO_RUN);
    expect(green.tracker.calls.map(({ method }) => method)).toStrictEqual(['mergeGroupRuns']);
    const addedLast = { ...out, events: [...out.events, queueEvent('added', newer)] };
    expect(await ran(world, { seed: { queues: { 70: addedLast } } })).toStrictEqual([QUIET, 0]);
    expect(await ran(world)).toStrictEqual([ONCE, 2]);
    const tie = { ...out, events: [...out.events, queueEvent('added', REMOVED_AT)] };
    expect(await ran(world, { seed: { queues: { 70: tie } } })).toStrictEqual([QUIET, 0]);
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
    expect(await pass(rig)).toBe(`${quiet(3)}; 3 not read`);
    expect(rig.fetches).toHaveLength(1);
    expect(writesIn(rig)).toBe(0);
    expect(await pass(rig)).toBe(`${quiet(3)}; queued 3 again after #5`);
    expect(rig.fetches).toHaveLength(2);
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
    expect(said).toBe(`${QUIET_TWO}; queued 2 again after #5, #6`);
  });

  it('[RQS-33] a pull request that left main, one that closes another issue now, one with no known base and a repair that merged off main queue nothing (invalid, exceptional, valid)', async () => {
    const world = waitingSeed([ONE]);
    expect(await ran(world)).toStrictEqual([ONCE, 2]);
    for (const [number, over, said] of [
      [70, { baseBranch: 'release' }, '1 not ready'],
      [70, { body: 'Closes #8' }, '1 not ready'],
      [70, { baseBranch: '' }, '1 not read'],
      [50, { baseBranch: 'release' }, '1 with a cause closed with no merged pull request'],
    ] as const) {
      const pulls = world.seed.pulls.map((p) => (p.number === number ? { ...p, ...over } : p));
      expect(await ran(world, { seed: { pulls } })).toStrictEqual([`${QUIET}; ${said}`, 0]);
    }
  });

  it('[RQS-35] a receipt of an older removal and a broken one stop nothing and leave the store with the next write (valid, invalid)', async () => {
    const rig = waitingKit(waitingSeed([ONE]));
    const stored = rig.kit.stored.value;
    const old = `70|${isoOf(Date.parse(REMOVED_AT) - 72 * HOUR)}`;
    rig.kit.stored.value = {
      ...(isRecord(stored) ? stored : {}),
      retries: [old, '70|no time', '70', 7],
    };
    expect(await pass(rig)).toBe(ONCE);
    expect(rig.kit.stored.value).toMatchObject({ retries: [`70|${REMOVED_AT}`] });
  });
});
