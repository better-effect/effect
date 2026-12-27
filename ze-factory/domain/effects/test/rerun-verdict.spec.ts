import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { PullCheck, PullSnapshot, ResultEffect } from '@better-effect/zf-model';
import { DEFAULT_RETRY } from '@better-effect/zf-process-rules';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { claimComment, runBench, seedBench, writeBodies } from '../src/testkit/effects-bench.ts';
import type { Bench, BenchSeed } from '../src/testkit/effects-bench.ts';
import type { EffectDeps } from '../src/effect-types.ts';
import { checkSequence, tableOf } from '../src/transitions.ts';
import { again, openPull, PULL, writes } from './review-kit.ts';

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
  const made: PullCheck = {
    name,
    status,
    link: 'https://x/runs/55',
    runId: 55,
    source: name === 'review/verdict' ? 'status' : 'job',
  };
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

const RED_JOB = checkOf('Verdict', 'failure', BEFORE);
const NEW_JOBS = [
  checkOf('Verdict', 'queued'),
  checkOf('Verdict', 'success', AFTER),
  checkOf('Verdict', 'failure', AFTER),
];
function bareOf(name: string, status: string, at: string): PullCheck {
  return { name, status, link: 'https://x/runs/55', runId: 55, at };
}

function sourced(check: PullCheck, source: 'job' | 'status'): PullCheck {
  return { ...check, source };
}

const BARE_SUCCESS = bareOf('review/verdict', 'success', APPROVED_AT);
const BARE_RED = bareOf('Verdict', 'failure', BEFORE);
const BARE_GREEN = bareOf('Verdict', 'success', AFTER);
const FALSE_RECEIPTS: readonly PullSnapshot['checks'][] = [
  [BARE_RED, CI, SUCCESS],
  [sourced(BARE_RED, 'status'), CI, SUCCESS],
  [BARE_GREEN, CI, SUCCESS],
  [sourced(BARE_GREEN, 'status'), CI, SUCCESS],
  [RED_JOB, CI, BARE_SUCCESS],
  [RED_JOB, CI, sourced(BARE_SUCCESS, 'job')],
  [],
];

type Change = (pull: PullSnapshot) => PullSnapshot | TrackerError;

function countOf(bench: Bench): number {
  return rerunArgs(bench).length;
}

function changing(bench: Bench, when: () => boolean, change: Change): EffectDeps {
  const { tracker } = bench.deps;
  const pull = (pullNumber: number) =>
    op<{ errors: TrackerError }>('changed-pull')(async (ctx) => {
      const found = await ctx.use(tracker.pull(pullNumber));
      const next = when() ? change(found) : found;
      return next instanceof TrackerError ? ctx.fail(next) : next;
    });
  return { ...bench.deps, tracker: { ...tracker, pull } };
}

function newerApproval(sha: string) {
  return { ...approval(sha), id: 903, createdAt: '2026-12-18T10:05:00Z' };
}

function approvedAgain(deps: EffectDeps, when: () => boolean): EffectDeps {
  const { tracker } = deps;
  const comments = (itemNumber: number) =>
    op<{ errors: TrackerError }>('changed-comments')(async (ctx) => {
      const found = await ctx.use(tracker.comments(itemNumber));
      return when() && itemNumber === SAMPLE_ISSUE ? [...found, newerApproval(FRESH)] : found;
    });
  return { ...deps, tracker: { ...tracker, comments } };
}

function onRead(wanted: number, counts: () => boolean = () => true): () => boolean {
  let read = 0;
  return () => {
    if (counts()) read += 1;
    return counts() && read === wanted;
  };
}

function withNew(job: PullCheck): Change {
  return (pull) => ({ ...pull, checks: [RED_JOB, job, CI, SUCCESS] });
}

function toFresh(pull: PullSnapshot): PullSnapshot {
  return { ...pull, headSha: FRESH, checks: [] };
}

function pairOf(patch: BenchSeed = {}, pull: Partial<PullSnapshot> = {}): Bench {
  return benchOf({ state: 'code-review', effects: [STATUS, RERUN], ...patch }, pull);
}

function queueOf(): Bench {
  return benchOf({
    effects: [RERUN, { kind: 'queue-pr' }],
    threads: { [PULL]: 0 },
    decisions: { [PULL]: 'APPROVED' },
  });
}

async function endOf(bench: Bench, deps: EffectDeps = bench.deps) {
  return again(bench, bench.input.result.effects, deps);
}

function intentLine(index: number, kind: string, head?: string): string {
  const receipt = head === undefined ? {} : { head };
  return `${JSON.stringify({ index, phase: 'intent', kind, at: BEFORE, receipt })}\n`;
}

const STATUS_LINE = intentLine(0, 'verdict-status', SAMPLE_SHA);

async function resumed(bench: Bench, lines: readonly string[]): Promise<Bench> {
  await writeBodies(bench, { 'effects.jsonl': lines.join('') });
  return bench;
}

const HALF_DONE: BenchSeed = { run: { effectsDone: 1 } };
const PAIR_LEDGERS = [[STATUS_LINE], [STATUS_LINE, intentLine(1, 'rerun-verdict')]];

const LOST = ['ambiguous-write', 'outage'] as const;

async function firstLookOf(cls: (typeof LOST)[number], word: string) {
  const bench = queueOf();
  bench.tracker.failNext('rerunVerdict', cls, { applied: true });
  const first = onRead(1, () => countOf(bench) > 0);
  const deps = changing(bench, first, withNew(checkOf('Verdict', word)));
  const end = await endOf(bench, { ...deps, budgets: DEFAULT_RETRY });
  return { end, sent: writes(bench) };
}

async function intentBenches(): Promise<readonly Bench[]> {
  const pair = await resumed(pairOf(HALF_DONE), [STATUS_LINE, intentLine(1, 'rerun-verdict')]);
  const alone = await resumed(benchOf(), [intentLine(0, 'rerun-verdict')]);
  return [pair, alone];
}

async function endOnRead(bench: Bench, read: number, change: Change) {
  const deps = { ...changing(bench, onRead(read), change), budgets: DEFAULT_RETRY };
  return endOf(bench, deps);
}

describe('rerun-verdict of an approved head', () => {
  it('[RVD-01] [regression] a merge run sends it alone, and the port gets the checked head (valid)', async () => {
    const bench = benchOf();
    expect(await refusalOf(bench)).toBe('done');
    expect(writes(bench)).toStrictEqual(['rerunVerdict']);
    expect(rerunArgs(bench)).toStrictEqual([[PULL, SAMPLE_SHA]]);
  });

  it('[RVD-02] [regression] a continued code review sends it with no new status (valid)', async () => {
    const bench = benchOf({ state: 'code-review' });
    expect(await refusalOf(bench)).toBe('done');
    expect(writes(bench)).toStrictEqual(['rerunVerdict']);
  });

  it('[RVD-03] [regression] it goes before queue-pr in one result (valid)', async () => {
    const bench = benchOf({
      effects: [RERUN, { kind: 'queue-pr' }],
      threads: { [PULL]: 0 },
      decisions: { [PULL]: 'APPROVED' },
    });
    expect(await refusalOf(bench)).toBe('done');
    expect(writes(bench)).toStrictEqual(['rerunVerdict', 'queuePull']);
  });

  it('[RVD-04] [regression] another head, no success and a job that is not red are refused by name (invalid)', async () => {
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

  it('[RVD-05] [regression] a QUEUED marker of this head refuses it (invalid)', async () => {
    const bench = benchOf({ comments: [approval(SAMPLE_SHA), queuedMarker(SAMPLE_SHA)] });
    expect(await refusalOf(bench)).toBe('a QUEUED marker names this head: read the log of Verdict');
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RVD-06] [regression] a second attempt with no QUEUED marker is refused, because Verdict started at or after the success (invalid)', async () => {
    const first = benchOf();
    const second = benchOf({}, withJob(checkOf('Verdict', 'failure', AFTER)));
    const equal = benchOf({}, withJob(checkOf('Verdict', 'failure', APPROVED_AT)));
    expect(await refusalOf(first)).toBe('done');
    expect(await refusalOf(second)).toBe(UNPROVEN);
    expect(await refusalOf(equal)).toBe(UNPROVEN);
    const benches = [first, second, equal];
    expect(benches.flatMap((bench) => writes(bench))).toStrictEqual(['rerunVerdict']);
  });

  it('[RVD-07] [regression] a check with no readable time is refused, and an old red job beside a running one is not red (exceptional)', async () => {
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

  it('[RVD-08] [regression] two of them in one result are a problem of the result (invalid)', () => {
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

  it('[RVD-09] [regression] a new approved head is free again after the QUEUED marker of the old one (valid)', async () => {
    const comments = [queuedMarker(SAMPLE_SHA), approval(FRESH)];
    const bench = benchOf({ comments }, { headSha: FRESH });
    expect(await refusalOf(bench)).toBe('done');
    expect(rerunArgs(bench)).toStrictEqual([[PULL, FRESH]]);
  });

  it('[RVD-10] [regression] a head that moved before the write ends the run as stale, and queue-pr is not sent (exceptional)', async () => {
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

describe('rerun-verdict after a push, a lost answer or a name collision', () => {
  it('[RVD-12] a push during the success write ends the pair as stale, and the new head gets no re-run (exceptional)', async () => {
    const bench = pairOf();
    const moved = changing(
      bench,
      () => writes(bench).includes('setVerdictStatus'),
      (pull) => ({ ...pull, headSha: FRESH }),
    );
    expect(await endOf(bench, moved)).toMatchObject({ kind: 'failed', index: 1, cause: 'stale' });
    expect(writes(bench)).toStrictEqual(['setVerdictStatus']);
  });

  it('[RVD-13] a pair that resumes at rerun-verdict on another head ends as stale, with an intent and with none (exceptional)', async () => {
    const pull = { headSha: FRESH, checks: [checkOf('Verdict', 'queued'), SUCCESS] };
    for (const lines of PAIR_LEDGERS) {
      const bench = await resumed(pairOf(HALF_DONE, pull), lines);
      expect(await endOf(bench)).toMatchObject({ kind: 'failed', index: 1, cause: 'stale' });
      expect(writes(bench)).toStrictEqual([]);
    }
  });

  it('[RVD-14] a lost answer sends one re-run when the new job is queued, passed or failed, alone and in the pair (exceptional)', async () => {
    for (const job of NEW_JOBS) {
      for (const bench of [benchOf(), pairOf()]) {
        bench.tracker.failNext('rerunVerdict', 'ambiguous-write', { applied: true });
        const deps = changing(bench, () => countOf(bench) > 0, withNew(job));
        expect(await endOf(bench, deps)).toMatchObject({ kind: 'done' });
        expect(rerunArgs(bench)).toStrictEqual([[PULL, SAMPLE_SHA]]);
      }
    }
  });

  it('[RVD-15] a run that resumes after the intent takes a job that started again as its re-run (exceptional)', async () => {
    for (const job of NEW_JOBS) {
      const seeded = benchOf({}, { checks: [RED_JOB, job, CI, SUCCESS] });
      const bench = await resumed(seeded, [intentLine(0, 'rerun-verdict')]);
      expect(await endOf(bench)).toMatchObject({ kind: 'done' });
      expect(writes(bench)).toStrictEqual([]);
    }
  });

  it('[RVD-16] [regression] a failed write with unchanged checks is sent again (valid)', async () => {
    for (const cls of ['outage', 'ambiguous-write'] as const) {
      const bench = benchOf();
      bench.tracker.failNext('rerunVerdict', cls);
      expect(await endOf(bench)).toMatchObject({ kind: 'done' });
      expect(countOf(bench)).toBe(2);
    }
  });

  it('[RVD-17] a lost answer is not sent again when the checks cannot be read or give no time (exceptional)', async () => {
    const gone = new TrackerError({
      message: 'gone',
      class: 'outage',
      status: undefined,
      write: false,
    });
    const unread = benchOf();
    const untimed = benchOf();
    for (const bench of [unread, untimed]) {
      bench.tracker.failNext('rerunVerdict', 'ambiguous-write');
    }
    const lost = changing(
      unread,
      () => countOf(unread) > 0,
      () => gone,
    );
    const hidden = changing(
      untimed,
      () => countOf(untimed) > 0,
      (pull) => ({ ...pull, checks: [checkOf('Verdict', 'failure'), CI, SUCCESS] }),
    );
    expect(await endOf(unread, lost)).toMatchObject({ kind: 'kept', cause: 'outage' });
    expect(await endOf(untimed, hidden)).toMatchObject({
      kind: 'failed',
      cause: 'snapshot-unreadable',
    });
    expect([countOf(unread), countOf(untimed)]).toStrictEqual([1, 1]);
  });

  it('[RVD-18] the first stale answer is final with the default budget, and queue-pr is not sent (exceptional)', async () => {
    const bench = queueOf();
    bench.tracker.failNext('rerunVerdict', 'stale');
    const end = await endOf(bench, { ...bench.deps, budgets: DEFAULT_RETRY });
    expect(end).toMatchObject({ kind: 'failed', cause: 'stale' });
    expect(end).toMatchObject({ detail: 'fake rerunVerdict failed: stale' });
    expect(writes(bench)).toStrictEqual(['rerunVerdict']);
  });

  it('[RVD-35] [regression] a stale status write is sent again, and the pair is written (valid)', async () => {
    const bench = pairOf();
    bench.tracker.failNext('setVerdictStatus', 'stale');
    const end = await endOf(bench, { ...bench.deps, budgets: DEFAULT_RETRY });
    expect(end).toMatchObject({ kind: 'done' });
    expect(writes(bench)).toStrictEqual(['setVerdictStatus', 'setVerdictStatus', 'rerunVerdict']);
  });

  it('[RVD-19] a check run named review/verdict, a commit status named Verdict and a check with no source prove nothing (invalid)', async () => {
    const run: PullCheck = { ...SUCCESS, source: 'job' };
    const pending = checkOf('review/verdict', 'pending', BEFORE);
    const noStatus = benchOf({}, { checks: [RED_JOB, run] });
    const waiting = benchOf({}, { checks: [RED_JOB, run, pending] });
    const bare = benchOf({}, { checks: [RED_JOB, BARE_SUCCESS] });
    const noJob = benchOf({}, { checks: [{ ...RED_JOB, source: 'status' }, SUCCESS] });
    const benches = [noStatus, waiting, bare];
    for (const bench of benches) {
      expect(await refusalOf(bench)).toBe('the head has no success of review/verdict');
    }
    expect(await refusalOf(noJob)).toBe('the job Verdict is not red');
    const bareJob = benchOf({}, { checks: [BARE_RED, SUCCESS] });
    expect(await refusalOf(bareJob)).toBe('the job Verdict is not red');
    expect([...benches, noJob, bareJob].flatMap((bench) => writes(bench))).toStrictEqual([]);
  });

  it('[RVD-20] a check run named review/verdict, or a check with no source, is not the read-back of a lost success status (invalid)', async () => {
    const run: PullCheck = { ...SUCCESS, source: 'job' };
    for (const check of [run, BARE_SUCCESS]) {
      const bench = pairOf({}, { checks: [RED_JOB, check] });
      bench.tracker.failNext('setVerdictStatus', 'ambiguous-write');
      expect(await endOf(bench)).toMatchObject({ kind: 'done' });
      expect(writes(bench)).toStrictEqual(['setVerdictStatus', 'setVerdictStatus', 'rerunVerdict']);
    }
  });

  it('[RVD-34] a check with the wrong source or with none is no receipt of a lost re-run (invalid)', async () => {
    for (const checks of FALSE_RECEIPTS) {
      const bench = queueOf();
      bench.tracker.failNext('rerunVerdict', 'ambiguous-write', { applied: true });
      const after = () => countOf(bench) > 0;
      const deps = changing(bench, after, (pull) => ({ ...pull, checks }));
      const end = await endOf(bench, { ...deps, budgets: DEFAULT_RETRY });
      expect(end).toMatchObject({ kind: 'failed', index: 0, cause: 'snapshot-unreadable' });
      expect(writes(bench)).toStrictEqual(['rerunVerdict']);
    }
  });

  it('[RVD-21] a job that shows up only after a second failed try stops the third one (exceptional)', async () => {
    const bench = benchOf();
    bench.tracker.failNext('rerunVerdict', 'ambiguous-write', { applied: true });
    bench.tracker.failNext('rerunVerdict', 'outage');
    const deps = changing(bench, () => countOf(bench) > 1, withNew(checkOf('Verdict', 'queued')));
    expect(await endOf(bench, deps)).toMatchObject({ kind: 'done' });
    expect(countOf(bench)).toBe(2);
  });
});

describe('the head of a pair, a head that moves in the read-back and a state that is not known', () => {
  it('[RVD-22] a newer approval of another head never moves the re-run of an earlier success, in one run (exceptional)', async () => {
    const bench = pairOf();
    const after = () => writes(bench).includes('setVerdictStatus');
    const moved = changing(bench, after, (pull) => ({ ...pull, headSha: FRESH }));
    const end = await endOf(bench, approvedAgain(moved, after));
    expect(end).toMatchObject({ kind: 'failed', index: 1, cause: 'stale' });
    expect(writes(bench)).toStrictEqual(['setVerdictStatus']);
    const still = pairOf();
    const later = () => writes(still).includes('setVerdictStatus');
    const approved = await endOf(still, approvedAgain(still.deps, later));
    expect(approved).toMatchObject({ kind: 'failed', index: 1, cause: 'stale' });
    expect(writes(still)).toStrictEqual(['setVerdictStatus']);
  });

  it('[RVD-23] a newer approval of another head never moves a pair that resumes, with an intent and with none (exceptional)', async () => {
    const comments = [approval(SAMPLE_SHA), newerApproval(FRESH)];
    for (const pull of [{ headSha: FRESH }, {}]) {
      for (const lines of PAIR_LEDGERS) {
        const bench = await resumed(pairOf({ ...HALF_DONE, comments }, pull), lines);
        expect(await endOf(bench)).toMatchObject({ kind: 'failed', index: 1, cause: 'stale' });
        expect(writes(bench)).toStrictEqual([]);
      }
    }
  });

  it('[RVD-24] [regression] a pair that resumes on the head of its success gets its re-run (valid)', async () => {
    for (const lines of PAIR_LEDGERS) {
      const bench = await resumed(pairOf(HALF_DONE), lines);
      expect(await endOf(bench)).toMatchObject({ kind: 'done' });
      expect(rerunArgs(bench)).toStrictEqual([[PULL, SAMPLE_SHA]]);
    }
  });

  it('[RVD-25] a pair that resumes with no recorded head of its success ends as stale (exceptional)', async () => {
    for (const lines of [[], [intentLine(0, 'verdict-status')]]) {
      const bench = await resumed(pairOf(HALF_DONE), lines);
      expect(await endOf(bench)).toMatchObject({ kind: 'failed', index: 1, cause: 'stale' });
      expect(writes(bench)).toStrictEqual([]);
    }
  });

  it('[RVD-26] a head that moves away in the first read-back and comes back ends as stale, and queue-pr is not sent (exceptional)', async () => {
    for (const cls of ['ambiguous-write', 'outage'] as const) {
      const bench = queueOf();
      bench.tracker.failNext('rerunVerdict', cls);
      const first = onRead(1, () => countOf(bench) > 0);
      const deps = { ...changing(bench, first, toFresh), budgets: DEFAULT_RETRY };
      const end = await endOf(bench, deps);
      expect(end).toMatchObject({ kind: 'failed', index: 0, cause: 'stale' });
      expect(JSON.stringify(end)).toContain(`is ${FRESH}, not the checked ${SAMPLE_SHA}`);
      expect(writes(bench)).toStrictEqual(['rerunVerdict']);
    }
  });

  it('[RVD-27] a pair that resumes with an intent and sees another head only in the read-back sends nothing (exceptional)', async () => {
    const lines = [STATUS_LINE, intentLine(1, 'rerun-verdict')];
    const bench = await resumed(pairOf(HALF_DONE), lines);
    const deps = { ...changing(bench, onRead(2), toFresh), budgets: DEFAULT_RETRY };
    const end = await endOf(bench, deps);
    expect(end).toMatchObject({ kind: 'failed', index: 1, cause: 'stale' });
    expect(JSON.stringify(end)).toContain('the read-back failed');
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RVD-28] a job with an empty or an unknown state is no proof of a re-run, and nothing more is sent (exceptional)', async () => {
    for (const word of ['', 'unknown']) {
      const bench = queueOf();
      bench.tracker.failNext('rerunVerdict', 'ambiguous-write', { applied: true });
      const deps = changing(bench, () => countOf(bench) > 0, withNew(checkOf('Verdict', word)));
      expect(await endOf(bench, deps)).toMatchObject({
        kind: 'failed',
        cause: 'snapshot-unreadable',
      });
      expect(writes(bench)).toStrictEqual(['rerunVerdict']);
    }
  });
});

describe('reads that disagree about the re-run', () => {
  it('[RVD-29] a job with an unknown state in the first read-back only is final, and a queued one is the re-run (exceptional)', async () => {
    for (const cls of LOST) {
      for (const word of ['', 'unknown']) {
        const { end, sent } = await firstLookOf(cls, word);
        expect(end).toMatchObject({ kind: 'failed', index: 0, cause: 'snapshot-unreadable' });
        expect(sent).toStrictEqual(['rerunVerdict']);
      }
      const queued = await firstLookOf(cls, 'queued');
      expect(queued.end).toMatchObject({ kind: 'done' });
      expect(queued.sent).toStrictEqual(['rerunVerdict', 'queuePull']);
    }
  });

  it('[RVD-30] a run that resumes takes a job that started again in its first snapshot as the re-run, also when the next read shows only the old job (exceptional)', async () => {
    for (const job of NEW_JOBS) {
      for (const bench of await intentBenches()) {
        expect(await endOnRead(bench, 1, withNew(job))).toMatchObject({ kind: 'done' });
        expect(writes(bench)).toStrictEqual([]);
      }
    }
  });

  it('[RVD-31] a run that resumes takes a queued job that only the read-back shows as the re-run (exceptional)', async () => {
    for (const bench of await intentBenches()) {
      const end = await endOnRead(bench, 2, withNew(checkOf('Verdict', 'queued')));
      expect(end).toMatchObject({ kind: 'done' });
      expect(writes(bench)).toStrictEqual([]);
    }
  });

  it('[RVD-32] [regression] a run that resumes and sees the unchanged red job in both reads sends one re-run (valid)', async () => {
    for (const bench of await intentBenches()) {
      const end = await endOf(bench, { ...bench.deps, budgets: DEFAULT_RETRY });
      expect(end).toMatchObject({ kind: 'done' });
      expect(rerunArgs(bench)).toStrictEqual([[PULL, SAMPLE_SHA]]);
    }
  });

  it('[RVD-33] a run that resumes sends nothing when its first snapshot shows an unknown state or another head (exceptional)', async () => {
    const unknown = withNew(checkOf('Verdict', ''));
    for (const bench of await intentBenches()) {
      const end = await endOnRead(bench, 1, unknown);
      expect(end).toMatchObject({ kind: 'failed', cause: 'snapshot-unreadable' });
      expect(writes(bench)).toStrictEqual([]);
    }
    for (const bench of await intentBenches()) {
      expect(await endOnRead(bench, 1, toFresh)).toMatchObject({ kind: 'failed', cause: 'stale' });
      expect(writes(bench)).toStrictEqual([]);
    }
  });
});
