import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { fakeLog } from '@better-effect/zf-testkit';
import { lossOf, runCancelled } from '../src/ci-lost.ts';
import { jobRow, runRow, trackerFault } from './support/ci-bench.ts';

const START_BY = 100;
const DEADLINE = 1000;
const TIMES = { startBy: START_BY, deadline: DEADLINE };
const WAITS = jobRow([], { started: false, done: false });
const WORKS = jobRow([], { done: false });
const LATE = 'the workflow run is late';
const NO_JOB = 'no job of the workflow run started in time';

describe('the loss of a CI run: unit tests generated from this BDD description: Given a run that a gate waits for, When the start time is over, Then a run that is not there is lost, and a run whose jobs all wait is lost only when a start needs a job (CLS-01, CLS-02); When the limit is over, Then the run is late, and it is a sign of a queue only when a job still waits (CLS-03); When the runner cancels a lost run, Then the result is an event, a failure also, and a port that cannot cancel does nothing (CLS-04)', () => {
  it('[CLS-01] a run that is not there is lost at the start time and not before (valid, invalid)', () => {
    const watched = { ...TIMES, run: undefined, jobs: undefined };
    expect(lossOf(watched, false, START_BY - 1)).toBeUndefined();
    expect(lossOf(watched, false, START_BY)).toStrictEqual({
      why: 'no workflow run started in time',
      queued: true,
    });
  });

  it('[CLS-02] a run with no started job is lost at the start time only when a start needs a job, and jobs that were not read say nothing (valid, invalid, exceptional)', () => {
    const run41 = runRow();
    for (const jobs of [[], [WAITS], [WAITS, WAITS]]) {
      const watched = { ...TIMES, run: run41, jobs };
      expect(lossOf(watched, true, START_BY - 1)).toBeUndefined();
      expect(lossOf(watched, true, START_BY)).toStrictEqual({ why: NO_JOB, queued: true });
      expect(lossOf(watched, false, START_BY)).toBeUndefined();
    }
    expect(lossOf({ ...TIMES, run: run41, jobs: [WAITS, WORKS] }, true, START_BY)).toBeUndefined();
    expect(lossOf({ ...TIMES, run: run41, jobs: undefined }, true, START_BY)).toBeUndefined();
  });

  it('[CLS-03] a late run is a sign of a queue only when one of its jobs still waits for a machine (valid, invalid, exceptional)', () => {
    const lossWith = (jobs: Parameters<typeof lossOf>[0]['jobs']) =>
      lossOf({ ...TIMES, run: runRow(), jobs }, false, DEADLINE);
    expect(lossWith([WAITS, WORKS])).toStrictEqual({ why: LATE, queued: true });
    expect(lossWith([])).toStrictEqual({ why: LATE, queued: true });
    expect(lossWith([WORKS])).toStrictEqual({ why: LATE });
    expect(lossWith(undefined)).toStrictEqual({ why: LATE });
  });

  it('[CLS-04] a cancel is an event with the run and the cause, a failed one holds its error, and a port that cannot cancel does nothing (valid, invalid, exceptional)', async () => {
    const log = fakeLog();
    const ask = { issue: 7, gate: 'vocabulary' };
    const detail = { ...ask, runId: 41, why: LATE };
    const none = await run(runCancelled({ cancelRun: undefined, log }, ask, 41, LATE));
    expect([none.kind, log.events]).toStrictEqual(['ok', []]);
    const works = () => async () => Promise.resolve(ok(undefined));
    const breaks = () => async () => Promise.resolve(err(trackerFault()));
    expect((await run(runCancelled({ cancelRun: works, log }, ask, 41, LATE))).kind).toBe('ok');
    expect((await run(runCancelled({ cancelRun: breaks, log }, ask, 41, LATE))).kind).toBe('ok');
    expect(log.events).toStrictEqual([
      { event: 'gate-remote-cancelled', detail },
      { event: 'gate-remote-cancel-failed', detail: { ...detail, error: 'gh: HTTP 502' } },
    ]);
  });
});
