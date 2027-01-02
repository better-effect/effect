import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import { mainCareJob } from '../src/job.ts';
import {
  CAUSE,
  MERGED_AT,
  REMOVED_AT,
  approvedPull,
  commentOf,
  ejected,
  issueOf,
  linkText,
  queueEvent,
  sha,
  value,
  verdictText,
  waitingKit,
  waitingSeed,
} from './support/main-care-rig.ts';
import {
  QUIET,
  QUIET_TWO,
  NOT_READ,
  ONE,
  pass,
  writesIn,
  run,
  ran,
  ONCE,
} from './support/requeue-rig.ts';
import type { RigOver, World } from './support/main-care-rig.ts';

describe('the fresh reads of the queue step: unit tests generated from this BDD description: Given a repaired cause and a linked pull request that changed since the shared view, When the job runs, Then only the fresh read decides, and nothing is queued that a worker or a person holds', () => {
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

  it('[RQS-14] the shared read of the comments picks the candidates, and a fresh read decides (valid, invalid)', async () => {
    const world = waitingSeed([ONE]);
    const verdict = { 7: world.seed.comments?.[7] ?? [] };
    const viewed = async (shared: boolean): Promise<[string, number]> => {
      const seed = shared ? { comments: verdict } : {};
      const rig = waitingKit(world, { seed });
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
    expect(await viewed(true)).toStrictEqual([`${QUIET}; 1 not ready`, 0]);
    expect(await viewed(false)).toStrictEqual([QUIET, 0]);
    expect(await ran(world)).toStrictEqual([ONCE, 2]);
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

  it('[RQS-23] of two open pull requests that close one issue, only the one that the runner works is queued (invalid, valid)', async () => {
    const world = waitingSeed([ONE]);
    const [linked] = world.board.pulls;
    const two = (other: string, ownBranch: string): World => ({
      ...world,
      board: {
        ...world.board,
        pulls: world.board.pulls.flatMap((each) => [
          { ...each, branch: ownBranch },
          { ...each, number: 75, branch: other, headSha: sha(75) },
        ]),
      },
    });
    expect(linked?.number).toBe(70);
    expect(await ran(two('issue-7', 'old-7'))).toStrictEqual([QUIET_TWO, 0]);
    const once = `${QUIET_TWO}; queued 1 again after #5`;
    expect(await ran(two('new-7', 'issue-7'))).toStrictEqual([once, 2]);
  });

  it('[RQS-25] the labels, the claims and the markers are read after the fetch and the diff, and a head that moved in between is not known (invalid, exceptional)', async () => {
    const rig = waitingKit(waitingSeed([ONE]));
    const order: string[] = [];
    const { git, tracker } = rig.ports;
    const noted: typeof tracker = {
      ...tracker,
      issue: (number) => {
        order.push(`issue ${String(number)}`);
        return tracker.issue(number);
      },
      claimRefs: () => {
        order.push('claims');
        return tracker.claimRefs();
      },
      comments: (number) => {
        order.push(`comments ${String(number)}`);
        return tracker.comments(number);
      },
      queuePull: (pr, head) => {
        order.push('queue');
        return tracker.queuePull(pr, head);
      },
    };
    const diff: typeof git.diff = (...args) => {
      order.push('diff');
      return git.diff(...args);
    };
    const ports = { ...rig.ports, git: { ...git, diff }, tracker: noted };
    expect(await pass({ ...rig, ports })).toBe(ONCE);
    expect(order.slice(order.indexOf('diff'), order.indexOf('queue') + 1)).toStrictEqual([
      'diff',
      'issue 7',
      'claims',
      'comments 70',
      'comments 7',
      'queue',
    ]);

    const taken = waitingKit(waitingSeed([ONE]));
    const late: typeof git.diff = (...args) => {
      taken.queues[70] = { ...ejected(70), entry: 'QUEUED' };
      return taken.ports.git.diff(...args);
    };
    const old = waitingKit(waitingSeed([ONE])).ports.tracker;
    const between = {
      ...taken.ports,
      git: { ...taken.ports.git, diff: late },
      tracker: { ...taken.ports.tracker, may: old },
    };
    expect(await pass({ ...taken, ports: between })).toMatch(NOT_READ);
    expect(writesIn(taken)).toBe(0);

    const moved = waitingKit(waitingSeed([ONE]));
    const heads = [sha(70), sha(71)];
    const pushed: typeof tracker = {
      ...moved.ports.tracker,
      pull: () => async () =>
        Promise.resolve(ok(approvedPull(70, { branch: 'issue-7', headSha: heads.shift() ?? '' }))),
    };
    const said = await pass({ ...moved, ports: { ...moved.ports, tracker: pushed } });
    expect(said).toBe(`${QUIET}; 1 not read`);
    expect(writesIn(moved)).toBe(0);
  });
});
