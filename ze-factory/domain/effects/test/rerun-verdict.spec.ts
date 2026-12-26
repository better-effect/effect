import { describe, expect, it } from '@rstest/core';
import type { PullCheck, PullSnapshot, ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_AGENT, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench, BenchSeed } from '../src/testkit/effects-bench.ts';
import { checkSequence, tableOf } from '../src/transitions.ts';
import { openPull, PULL, writes } from './review-kit.ts';

const RERUN: ResultEffect = { kind: 'rerun-verdict' };
const STATUS: ResultEffect = {
  kind: 'verdict-status',
  state: 'success',
  description: `APPROVED round 1 by ${SAMPLE_MODEL}`,
};
const FRESH = 'e'.repeat(40);
const BEFORE = '2026-12-24T21:57:00Z';
const APPROVED_AT = '2026-12-24T22:13:04Z';
const AFTER = '2026-12-24T22:30:00Z';
const UNPROVEN =
  'no proof that Verdict started before the success of review/verdict, so a re-run could repeat: read its log';

function checkOf(name: string, status: string, at?: string): PullCheck {
  const made = { name, status, link: 'https://x/runs/55', runId: 55 };
  return at === undefined ? made : { ...made, at };
}

const SUCCESS = checkOf('review/verdict', 'success', APPROVED_AT);
const CI = checkOf('CI', 'failure', BEFORE);

function withJob(job: PullCheck): Partial<PullSnapshot> {
  return { checks: [job, CI, SUCCESS] };
}

function withStatus(status: PullCheck): Partial<PullSnapshot> {
  return { checks: [checkOf('Verdict', 'failure', BEFORE), CI, status] };
}

function approval(sha: string) {
  const body = `VERDICT: APPROVED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${sha}`;
  return { ...claimComment(901), body };
}

function queuedMarker(sha: string) {
  return { ...claimComment(902), body: `QUEUED sha=${sha}` };
}

function benchOf(patch: BenchSeed = {}, pull: Partial<PullSnapshot> = {}): Bench {
  const checks = [checkOf('Verdict', 'failure', BEFORE), CI, SUCCESS];
  return seedBench({
    state: 'merge',
    effects: [RERUN],
    pulls: [{ ...openPull(), checks, ...pull }],
    comments: [approval(SAMPLE_SHA)],
    ...patch,
  });
}

async function refusalOf(bench: Bench): Promise<string> {
  const end = await runBench(bench);
  return end.kind === 'refused' ? end.why : end.kind;
}

function rerunArgs(bench: Bench) {
  return bench.tracker.calls
    .filter((call) => call.method === 'rerunVerdict')
    .map((call) => call.args);
}

describe('rerun-verdict of an approved head', () => {
  it('[RVD-01] a merge run sends it alone, and the port gets the checked head (valid)', async () => {
    const bench = benchOf();
    expect(await refusalOf(bench)).toBe('done');
    expect(writes(bench)).toStrictEqual(['rerunVerdict']);
    expect(rerunArgs(bench)).toStrictEqual([[PULL, SAMPLE_SHA]]);
  });

  it('[RVD-02] a continued code review sends it with no new status (valid)', async () => {
    const bench = benchOf({ state: 'code-review' });
    expect(await refusalOf(bench)).toBe('done');
    expect(writes(bench)).toStrictEqual(['rerunVerdict']);
  });

  it('[RVD-03] it goes before queue-pr in one result (valid)', async () => {
    const bench = benchOf({
      effects: [RERUN, { kind: 'queue-pr' }],
      threads: { [PULL]: 0 },
      decisions: { [PULL]: 'APPROVED' },
    });
    expect(await refusalOf(bench)).toBe('done');
    expect(writes(bench)).toStrictEqual(['rerunVerdict', 'queuePull']);
  });

  it('[RVD-04] another head, no success and a job that is not red are refused by name (invalid)', async () => {
    const other = benchOf({ comments: [approval(FRESH)] });
    const pending = benchOf({}, { checks: [checkOf('Verdict', 'failure', BEFORE), CI] });
    const green = benchOf({}, withJob(checkOf('Verdict', 'success', BEFORE)));
    expect(await refusalOf(other)).toBe(
      'rerun-verdict follows a success status, or needs an approved head',
    );
    expect(await refusalOf(pending)).toBe('the head has no success of review/verdict');
    expect(await refusalOf(green)).toBe('the job Verdict is not red');
    expect([other, pending, green].flatMap((bench) => writes(bench))).toStrictEqual([]);
  });

  it('[RVD-05] a QUEUED marker of this head refuses it (invalid)', async () => {
    const bench = benchOf({ comments: [approval(SAMPLE_SHA), queuedMarker(SAMPLE_SHA)] });
    expect(await refusalOf(bench)).toBe('a QUEUED marker names this head: read the log of Verdict');
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RVD-06] a second attempt with no QUEUED marker is refused, because Verdict started at or after the success (invalid)', async () => {
    const first = benchOf();
    const second = benchOf({}, withJob(checkOf('Verdict', 'failure', AFTER)));
    const equal = benchOf({}, withJob(checkOf('Verdict', 'failure', APPROVED_AT)));
    expect(await refusalOf(first)).toBe('done');
    expect(await refusalOf(second)).toBe(UNPROVEN);
    expect(await refusalOf(equal)).toBe(UNPROVEN);
    const benches = [first, second, equal];
    expect(benches.flatMap((bench) => writes(bench))).toStrictEqual(['rerunVerdict']);
  });

  it('[RVD-07] a check with no readable time is refused, and an old red job beside a running one is not red (exceptional)', async () => {
    const red = checkOf('Verdict', 'failure', BEFORE);
    const queued = checkOf('Verdict', 'queued');
    const untimed = benchOf({}, withJob(checkOf('Verdict', 'failure')));
    const undated = benchOf({}, withJob(checkOf('Verdict', 'failure', 'no date')));
    const noTime = benchOf({}, withStatus(checkOf('review/verdict', 'success')));
    const noDate = benchOf({}, withStatus(checkOf('review/verdict', 'success', 'no date')));
    const running = benchOf({}, { checks: [red, queued, SUCCESS] });
    const turned = benchOf({}, { checks: [queued, red, SUCCESS] });
    expect(await refusalOf(untimed)).toBe(UNPROVEN);
    expect(await refusalOf(undated)).toBe(UNPROVEN);
    expect(await refusalOf(noTime)).toBe(UNPROVEN);
    expect(await refusalOf(noDate)).toBe(UNPROVEN);
    expect(await refusalOf(running)).toBe('the job Verdict is not red');
    expect(await refusalOf(turned)).toBe('the job Verdict is not red');
    const benches = [untimed, undated, noTime, noDate, running, turned];
    expect(benches.flatMap((bench) => writes(bench))).toStrictEqual([]);
  });

  it('[RVD-08] two of them in one result are a problem of the result (invalid)', () => {
    const problems = checkSequence(
      [STATUS, RERUN, RERUN],
      tableOf(),
      { outcome: 'completed', releaseReason: 'done' },
      'code-review',
    );
    expect(problems.map((problem) => problem.message)).toStrictEqual([
      'at most one rerun-verdict effect in a result',
    ]);
  });

  it('[RVD-09] a new approved head is free again after the QUEUED marker of the old one (valid)', async () => {
    const comments = [queuedMarker(SAMPLE_SHA), approval(FRESH)];
    const bench = benchOf({ comments }, { headSha: FRESH });
    expect(await refusalOf(bench)).toBe('done');
    expect(rerunArgs(bench)).toStrictEqual([[PULL, FRESH]]);
  });

  it('[RVD-10] a head that moved before the write ends the run as stale, and queue-pr is not sent (exceptional)', async () => {
    const bench = benchOf({
      effects: [RERUN, { kind: 'queue-pr' }],
      threads: { [PULL]: 0 },
      decisions: { [PULL]: 'APPROVED' },
    });
    bench.tracker.failNext('rerunVerdict', 'stale');
    expect(await runBench(bench)).toMatchObject({ kind: 'failed', index: 0, cause: 'stale' });
    expect(writes(bench)).toStrictEqual(['rerunVerdict']);
  });

  it('[RVD-11] [regression] the pair of a success status and rerun-verdict is written as before (valid)', async () => {
    const bench = benchOf({ state: 'code-review', effects: [STATUS, RERUN] });
    expect(await refusalOf(bench)).toBe('done');
    expect(writes(bench)).toStrictEqual(['setVerdictStatus', 'rerunVerdict']);
  });
});
