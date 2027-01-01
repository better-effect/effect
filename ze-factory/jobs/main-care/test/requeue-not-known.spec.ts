import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import type { CiJob } from '@better-effect/zf-ports';
import { mainCareJob } from '../src/job.ts';
import {
  REMOVED_AT,
  approvedPull,
  groupRun,
  issueOf,
  sha,
  waitingKit,
  waitingSeed,
} from './support/main-care-rig.ts';
import {
  GATE_LOG,
  QUIET,
  NO_RUN,
  NOT_READ,
  ONE,
  pass,
  outage,
  noGit,
  queuedIn,
  writesIn,
  run,
  ran,
  ONCE,
} from './support/requeue-rig.ts';
import { HVQ_206_LOG } from './fixtures/queue-logs.ts';
import type { MainCareKit, RigOver } from './support/main-care-rig.ts';

const jobOf = (id: number, conclusions: readonly string[], done = true): CiJob => ({
  id,
  headSha: sha(1),
  started: true,
  done,
  steps: conclusions.map((conclusion) => ({ name: 'Static', done: true, conclusion })),
});

const withJobs = async (others: readonly CiJob[]): Promise<[string, number]> => {
  const runs = [groupRun(1, 70, { startedAt: isoOf(Date.parse(REMOVED_AT) - 1000) })];
  const rig = waitingKit(waitingSeed([ONE]), { runs });
  const { ciRuns } = rig.ports.tracker;
  if (ciRuns === undefined) return ['no CI runs', 0];
  const jobsOf: typeof ciRuns.jobsOf = (id) => async (env) => {
    const jobs = await ciRuns.jobsOf(id)(env);
    return jobs.kind === 'ok' ? ok([...others, ...jobs.value]) : jobs;
  };
  const tracker = { ...rig.ports.tracker, ciRuns: { ...ciRuns, jobsOf } };
  const said = await pass({ ...rig, ports: { ...rig.ports, tracker } });
  return [said, writesIn(rig)];
};

describe('what the job does not know about a pull request: unit tests generated from this BDD description: Given a repaired cause and a fact that the job cannot read or that is not settled, When the job runs, Then nothing is queued in this pass, and the pull request is counted as not read', () => {
  it('[RQS-19] a second open cause stops the pull request also when the link step fails, and the next pass links it (exceptional)', async () => {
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
      expect(await pass(rig)).toContain('no shared cause; 1 not read for a link; 1 not ready');
      expect(queuedIn(rig)).toStrictEqual([]);
      expect(await pass(rig)).toContain('no shared cause; linked 1 to a cause');
      expect(rig.tracker.commentsOf(70).at(-1)?.body).toContain('causes on main: #5, #6.');
      expect(queuedIn(rig)).toStrictEqual([]);
    }
  });

  it('[RQS-20] a pull request whose failed run has no readable log is not read in this pass, and an older run, a later one or one of another pull request holds nothing (exceptional, valid)', async () => {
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
    expect(await pass(rig)).toMatch(NOT_READ);
    expect(writesIn(rig)).toBe(0);
    rig.broken.delete(1);
    expect(await pass(rig)).toContain('no shared cause; linked 1 to a cause');
    expect(queuedIn(rig)).toStrictEqual([]);

    const free = waitingKit(world, {
      runs: [
        groupRun(2, 70, at(2000)),
        groupRun(1, 70, at(1000)),
        groupRun(3, 99, at(500)),
        groupRun(5, 70, at(-1000)),
      ],
    });
    for (const id of [2, 3, 5]) free.broken.add(id);
    expect(await pass(free)).toContain('queued 1 again after #5');
  });

  it('[RQS-22] a failed run that the count cannot judge holds its pull request: the log of the group ahead is unread, that group runs, or the checks of the head ran when the job read the log (exceptional, valid)', async () => {
    const at = (before: number) => ({ startedAt: isoOf(Date.parse(REMOVED_AT) - before) });
    const own = groupRun(1, 70, { ...at(1000), baseSha: sha(404) });
    const ahead = groupRun(4, 99, { ...at(2000), headSha: sha(404) });
    const of = (runs: RigOver['runs'], open = true): MainCareKit => {
      const world = waitingSeed([ONE]);
      const second = issueOf(6, { title: 'tools:jscpd fails often' });
      return waitingKit(world, {
        ...(runs === undefined ? {} : { runs }),
        logs: { 1: `${GATE_LOG}\n${HVQ_206_LOG}`, 4: 'no known failure' },
        seed: {
          issues: [...world.seed.issues, ...(open ? [second] : [])],
          pulls: [...world.seed.pulls, approvedPull(99)],
        },
      });
    };
    const unread = of([ahead, own]);
    unread.broken.add(4);
    expect(await pass(unread)).toMatch(NOT_READ);
    expect(writesIn(unread)).toBe(0);
    unread.broken.delete(4);
    expect(await pass(unread)).toContain('linked 1 to a cause');
    expect(queuedIn(unread)).toStrictEqual([]);

    const running = of([{ ...ahead, state: 'running' }, own]);
    expect(await pass(running)).toMatch(NOT_READ);
    expect(writesIn(running)).toBe(0);

    const early = of([own]);
    const { tracker } = early.ports;
    const checks = [{ name: 'unit', status: 'pending', link: '', runId: null }];
    const busy: typeof tracker = {
      ...tracker,
      pull: () => async () => Promise.resolve(ok(approvedPull(70, { branch: 'issue-7', checks }))),
    };
    await pass({ ...early, ports: { ...early.ports, tracker: busy } });
    expect(await pass(early)).toMatch(NOT_READ);
    expect(writesIn(early)).toBe(0);

    expect(await pass(of([ahead, own], false))).toContain('queued 1 again after #5');
  });

  it('[RQS-31] a second open cause whose key the group ahead also holds stops the pull request, and with no open issue for it the pull request is queued (invalid, valid)', async () => {
    const at = (before: number) => ({ startedAt: isoOf(Date.parse(REMOVED_AT) - before) });
    const own = groupRun(1, 70, { ...at(1000), baseSha: sha(404) });
    const ahead = groupRun(4, 99, { ...at(2000), headSha: sha(404) });
    const of = (open: boolean): MainCareKit => {
      const world = waitingSeed([ONE]);
      const second = issueOf(6, { title: 'tools:jscpd fails often' });
      return waitingKit(world, {
        runs: [ahead, own],
        logs: { 1: `${GATE_LOG}\n${HVQ_206_LOG}`, 4: GATE_LOG },
        seed: {
          issues: [...world.seed.issues, ...(open ? [second] : [])],
          pulls: [...world.seed.pulls, approvedPull(99)],
        },
      });
    };
    const held = of(true);
    expect(await pass(held)).toContain('1 not ready');
    expect(queuedIn(held)).toStrictEqual([]);
    expect(await pass(held)).toContain('1 not ready');
    expect(queuedIn(held)).toStrictEqual([]);

    const free = of(false);
    expect(await pass(free)).toContain('queued 1 again after #5');
    expect(queuedIn(free)).toHaveLength(1);
  });

  it('[RQS-24] each read of the queue step that is lost gives "not read" and no write, and the next pass queues the pull request once (exceptional)', async () => {
    const reads = [
      'issue',
      'endedPullOf',
      'pull',
      'queueState',
      'issuesWithLabel',
      'unresolvedThreads',
      'reviewDecision',
      'dependencies',
      'claimRefs',
      'comments',
    ] as const;
    for (const read of reads) {
      const rig = waitingKit(waitingSeed([ONE]));
      const { tracker } = rig.ports;
      const lost: typeof tracker = {
        ...tracker,
        [read]: () => async () => Promise.resolve(err(outage())),
      };
      const done = await mainCareJob.prepare({ ...rig.ports, tracker: lost }, rig.pass)({});
      const plan = done.kind === 'ok' ? done.value : undefined;
      expect([read, writesIn(rig)]).toStrictEqual([read, 0]);
      const said = `${QUIET}; 1 not read`;
      expect(plan).toStrictEqual(
        ['issuesWithLabel', 'comments'].includes(read)
          ? undefined
          : { kind: 'done', summary: said },
      );
      expect(await pass(rig)).toBe(ONCE);
      expect(queuedIn(rig)).toHaveLength(1);
    }
    for (const item of [70, 7]) {
      const rig = waitingKit(waitingSeed([ONE]));
      const { tracker } = rig.ports;
      const lost: typeof tracker = {
        ...tracker,
        may: tracker,
        comments: (number) =>
          number === item ? async () => Promise.resolve(err(outage())) : tracker.comments(number),
      };
      const ports = { ...rig.ports, tracker: lost };
      expect(await pass({ ...rig, ports })).toBe(`${QUIET}; 1 not read`);
      expect(writesIn(rig)).toBe(0);
    }
    for (const read of ['revParse', 'diff'] as const) {
      const rig = waitingKit(waitingSeed([ONE]));
      const git = { ...rig.ports.git, [read]: () => async () => Promise.resolve(err(noGit())) };
      const note = read === 'revParse' ? '; newer lint rules not read: no fresh main' : '';
      expect(await pass({ ...rig, ports: { ...rig.ports, git } })).toBe(
        `${QUIET}; 1 not read${note}`,
      );
      expect(writesIn(rig)).toBe(0);
    }
  });

  it('[RQS-32] a failed cause lookup after the diff, a lost issue or a lost second head stops just this attempt', async () => {
    for (const read of ['labels', 'issue', 'head']) {
      const rig = waitingKit(waitingSeed([ONE]));
      const { tracker } = rig.ports;
      let pulls = 0;
      let losses = 0;
      const lose = async () => {
        losses += 1;
        return Promise.resolve(err(outage()));
      };
      const lost: typeof tracker = {
        ...tracker,
        pull: (pr) => {
          pulls += 1;
          return read === 'head' && pulls === 2 ? lose : tracker.pull(pr);
        },
        issue: (number) => (read === 'issue' && number === 7 ? lose : tracker.issue(number)),
        issuesWithLabel: (label, since) =>
          read === 'labels' && pulls > 0 ? lose : tracker.issuesWithLabel(label, since),
      };
      const ports = { ...rig.ports, tracker: lost };
      expect(await pass({ ...rig, ports })).toBe(`${QUIET}; 1 not read`);
      expect([read, losses, writesIn(rig)]).toStrictEqual([read, 1, 0]);
      expect(await pass(rig)).toBe(ONCE);
      expect(queuedIn(rig)).toHaveLength(1);
    }
  });

  it('[RQS-26] an ejection that is older than the runs of 48 hours is not known (exceptional)', async () => {
    expect(await ran(waitingSeed([ONE]), { runs: [] })).toStrictEqual([`${NO_RUN}; 1 not read`, 0]);
  });

  it('[RQS-27] an ejection whose newest group run did not fail is not read, also with an older failed run of the same stay (exceptional)', async () => {
    const at = (before: number) => ({ startedAt: isoOf(Date.parse(REMOVED_AT) - before) });
    for (const state of ['running', 'cancelled', 'passed'] as const) {
      const runs = [groupRun(1, 70, at(1000)), groupRun(4, 70, { ...at(100), state })];
      const [rig, said] = await run(waitingSeed([ONE]), { runs });
      expect([state, said]).toStrictEqual([state, expect.stringMatching(NOT_READ)]);
      expect(writesIn(rig)).toBe(0);
    }
  });

  it('[RQS-28] a job of the failed run that ended with no failed step and no success is a cause that nobody read (exceptional, valid)', async () => {
    const unread = [expect.stringMatching(NOT_READ), 0];
    for (const ends of [['success', 'cancelled', 'success'], ['success', ''], []]) {
      const others = [jobOf(2, ends), jobOf(3, ['success'])];
      expect([ends, await withJobs(others)]).toStrictEqual([ends, unread]);
    }
    const passed = [jobOf(2, ['success', 'skipped', 'neutral']), jobOf(3, ['success'])];
    expect(await withJobs(passed)).toStrictEqual([ONCE, 2]);
  });

  it('[RQS-29] a failed job with a second step that failed or did not end well, a job that still runs and a full page of jobs are a cause that nobody read (exceptional, valid)', async () => {
    const unread = [expect.stringMatching(NOT_READ), 0];
    for (const ends of [
      ['failure', 'cancelled'],
      ['failure', ''],
      ['failure', 'timed_out'],
      ['failure', 'a new word'],
    ]) {
      expect([ends, await withJobs([jobOf(2, ends)])]).toStrictEqual([ends, unread]);
    }
    expect(await withJobs([jobOf(2, ['success'], false)])).toStrictEqual(unread);
    const passed = (count: number) =>
      Array.from({ length: count }, (_, index) => jobOf(10 + index, ['success']));
    expect(await withJobs(passed(99))).toStrictEqual(unread);
    expect(await withJobs(passed(98))).toStrictEqual([ONCE, 2]);
    expect(await withJobs([jobOf(2, ['success', 'failure', 'skipped'])])).toStrictEqual([ONCE, 2]);
  });

  it('[RQS-30] a run in the second of the removal and a second run of one group leave the ejection not read (exceptional)', async () => {
    const at = (before: number) => ({ startedAt: isoOf(Date.parse(REMOVED_AT) - before) });
    const older = groupRun(1, 70, at(2000));
    for (const late of [
      groupRun(2, 70, at(0)),
      groupRun(2, 70, { ...at(1000), headSha: sha(1) }),
    ]) {
      const [rig, said] = await run(waitingSeed([ONE]), { runs: [older, late] });
      expect(said).toMatch(NOT_READ);
      expect(writesIn(rig)).toBe(0);
    }
  });
});
