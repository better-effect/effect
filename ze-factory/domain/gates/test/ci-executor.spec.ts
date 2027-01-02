import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { GateAnswer, GateAsk } from '@better-effect/zf-ports';
import { FAKE_SHA } from '@better-effect/zf-testkit';
import {
  BRANCH,
  ISSUE,
  LINT_RED_LOG,
  LINT_RED_SECTION,
  askOf,
  ciBench,
  jobRow,
  runRow,
  stepRow,
  trackerFault,
} from './support/ci-bench.ts';
import type { CiSeed } from './support/ci-bench.ts';

const STEP = 'Runner gate lint-types';
const OTHER_SHA = 'e'.repeat(40);
const PR_STEP =
  'Affected projects (pnpm nx affected -t lint,typecheck,build,size,dist-scan,api-report --base=origin/main)';
const PR_RUN = runRow({
  id: 12,
  path: '.github/workflows/ci.yml',
  event: 'pull_request',
  headBranch: 'issue-3570',
});

const CLEAN_STEP = 'Runner gate clean-room';
const CLEAN_ASK = {
  gate: 'clean-room',
  step: 'clean-room',
  command: ['node', '/main/clean-room.ts', 'packages'],
};
const CLEAN_SEED: CiSeed = {
  config: { ciGates: ['lint-types', 'clean-room'] },
  workflowText: `      - name: ${CLEAN_STEP}\n`,
};

async function asked(bench: ReturnType<typeof ciBench>, patch: Partial<GateAsk> = {}) {
  const done = await run(bench.executor.run(askOf(patch)), {}, { clock: bench.clock });
  const answer: GateAnswer | undefined = done.kind === 'ok' ? done.value : undefined;
  return answer;
}

async function answered(seed: CiSeed, patch: Partial<GateAsk> = {}) {
  const bench = ciBench(seed);
  return { bench, answer: await asked(bench, patch) };
}

function pushesOf(bench: ReturnType<typeof ciBench>): number {
  return bench.git.calls.filter((call) => call.method === 'pushSha').length;
}

describe('the CI executor of a gate: unit tests generated from this BDD description: Given a gate that the config sends to CI, When no run exists for the head, Then the runner pushes the head to a gate branch, waits for the step of the gate and passes with it, and a second gate of the head starts no second run (CIX-01, CIX-02), a failed step gives its own part of the log (CIX-03), and a run that PR CI made for the head is used and nothing is pushed (CIX-04); When a run is of another sha, repository, event, workflow or branch, Then it is refused (CIX-05, CIX-06); When no run starts, the run is late, the step is skipped or cancelled, or the PR step failed, Then the answer is a fallback with its cause (CIX-07 to CIX-10); When the branch changes .github, holds no workflow, cannot be pushed or the tracker refuses a read, Then the answer is a fallback (CIX-11 to CIX-13); When a gate is not listed or the run is stopped, Then CI is not asked or no longer awaited (CIX-14, CIX-15); When the round ends, Then only a branch that this runner pushed is deleted (CIX-16); When an older gate branch of the item refuses the push, Then it is deleted and the head is pushed once more (CIX-17); When two gates of one item ask at the same time, Then they share one push (CIX-18); When the workflow has two jobs, Then a step is found in either job, and a failed step is answered when its own job ended while the other job still runs (CIX-19); Given shareReads, When more gates of one head wait, Then one read of the jobs serves them all, an answer that a read already holds costs no read, and an old read is made again (CIX-20, CIX-21), and without the key each gate reads for itself (CIX-22); Given the clean room, whose command is no nx target, Then only its own step answers it (CIX-23), a commit whose workflow has no such step falls back at once with no push (CIX-24), and a run of the PR never answers it (CIX-25); Given a GitHub that is slow, When no machine takes a job of the run, Then with startNeedsJob the gate falls back after the start time, and without it after the whole limit (CIX-26), a job that started or that was not read is no such loss (CIX-27); Given cancelLostRuns, When a run that the runner started is late or did not start, Then the runner cancels it once and says so (CIX-28), a cancel that fails or a port that cannot cancel changes no answer (CIX-29), and a run of the PR, a run that is not found, a run that gave an answer and a config with no key are never cancelled (CIX-30); When a gate comes after the loss, Then its answer does not count as a new one (CIX-31)', () => {
  it('[CIX-01] a passing step of the started run is a pass with code 0, and the log is not read (valid)', async () => {
    const { bench, answer } = await answered({
      runs: [[], [], [runRow()]],
      jobs: [[jobRow([stepRow(STEP, '')], { done: false })], [jobRow([stepRow(STEP)])]],
    });
    expect(answer).toStrictEqual({ kind: 'ran', code: 0, log: '', runId: 41, source: 'started' });
    const push = bench.git.calls.find((call) => call.method === 'pushSha');
    expect(push?.args).toStrictEqual([{ sha: FAKE_SHA, branch: BRANCH }]);
    expect(bench.calls.filter((call) => call.startsWith('log'))).toStrictEqual([]);
  });

  it('[CIX-02] the second gate of the same head uses the run of the first and pushes nothing (valid)', async () => {
    const bench = ciBench({
      runs: [[], [runRow()]],
      jobs: [[jobRow([stepRow(STEP), stepRow('Runner gate vocabulary')])]],
    });
    expect(await asked(bench)).toMatchObject({ kind: 'ran', code: 0 });
    const second = await asked(bench, { gate: 'vocabulary', step: 'vocabulary' });
    expect(second).toMatchObject({ kind: 'ran', code: 0, runId: 41 });
    expect(pushesOf(bench)).toBe(1);
  });

  it('[CIX-03] a failed step gives code 1 and only the part of the log of that gate (invalid)', async () => {
    const log = `setup text\nrunner-gate: vocabulary\nold words\n${LINT_RED_SECTION}\nrunner-gate: api-report\nreport text`;
    const { answer } = await answered({
      runs: [[runRow()]],
      jobs: [
        [jobRow([stepRow(STEP, 'failure')], { done: false })],
        [jobRow([stepRow(STEP, 'failure')])],
      ],
      log,
    });
    expect(answer).toMatchObject({ kind: 'ran', code: 1, runId: 41 });
    expect(answer?.kind === 'ran' ? answer.log : '').toBe(LINT_RED_LOG);
  });

  it('[CIX-04] a step of PR CI that covers the command for the same head is awaited, and no run is started (valid)', async () => {
    const { bench, answer } = await answered({
      runs: [[PR_RUN]],
      jobs: [[jobRow([stepRow(PR_STEP, '')], { done: false })], [jobRow([stepRow(PR_STEP)])]],
    });
    expect(answer).toStrictEqual({ kind: 'ran', code: 0, log: '', runId: 12, source: 'reused' });
    expect(pushesOf(bench)).toBe(0);
  });

  it('[CIX-05] a run of another sha, repository, event, workflow or branch is refused (invalid)', async () => {
    const wrong = [
      { headSha: OTHER_SHA },
      { headRepository: 'fork/effect' },
      { event: 'workflow_dispatch' },
      { path: '.github/workflows/other.yml' },
      { headBranch: 'zf-gates/green/issue-1' },
    ];
    for (const patch of wrong) {
      const { bench, answer } = await answered({
        runs: [[runRow(patch)]],
        jobs: [[jobRow([stepRow(STEP)])]],
      });
      expect(answer).toStrictEqual({
        kind: 'fallback',
        why: 'no workflow run started in time',
        queued: true,
      });
      expect(bench.calls.filter((call) => call.startsWith('jobs'))).toStrictEqual([]);
    }
  });

  it('[CIX-06] a job that names another sha than its run is refused (invalid)', async () => {
    const { answer } = await answered({
      runs: [[runRow()]],
      jobs: [[jobRow([stepRow(STEP)], { headSha: OTHER_SHA })]],
    });
    expect(answer).toStrictEqual({
      kind: 'fallback',
      why: 'run 41 has no step for lint-types',
    });
  });

  it('[CIX-07] a run that does not start in time falls back, and the next gate of the head does not wait again (exceptional)', async () => {
    const bench = ciBench();
    expect(await asked(bench)).toMatchObject({ why: 'no workflow run started in time' });
    const slept = bench.clock.slept.length;
    expect(await asked(bench, { step: 'lint-types-repository' })).toMatchObject({
      kind: 'fallback',
    });
    expect(bench.clock.slept).toHaveLength(slept);
  });

  it('[CIX-08] a run that does not end in time falls back (exceptional)', async () => {
    const { bench, answer } = await answered({
      runs: [[runRow()]],
      jobs: [[jobRow([stepRow(STEP, '')], { done: false })]],
      config: { limitMinutes: 2, pollSeconds: 20 },
    });
    expect(answer).toStrictEqual({ kind: 'fallback', why: 'the workflow run is late' });
    expect(bench.clock.slept).toHaveLength(6);
  });

  it('[CIX-09] a step that is skipped or cancelled, or that did not end, is no verdict (invalid)', async () => {
    for (const conclusion of ['skipped', 'cancelled', '']) {
      const { answer } = await answered({
        runs: [[runRow()]],
        jobs: [[jobRow([stepRow(STEP, conclusion)])]],
      });
      expect(answer?.kind).toBe('fallback');
    }
  });

  it('[CIX-10] a failed step of PR CI is no finding, because the step holds other targets too (invalid)', async () => {
    const { answer } = await answered({
      runs: [[PR_RUN]],
      jobs: [[jobRow([stepRow(PR_STEP, 'failure')])]],
    });
    expect(answer).toStrictEqual({
      kind: 'fallback',
      why: 'the step of lint-types in run 12 is failure',
    });
  });

  it('[CIX-11] a branch that changes a file under .github is never judged by its own workflow (invalid)', async () => {
    const { bench, answer } = await answered({
      git: { diff: 'packages/core/src/a.ts\n.github/actions/setup/action.yml\n' },
      runs: [[runRow()]],
      jobs: [[jobRow([stepRow(STEP)])]],
    });
    expect(answer).toStrictEqual({
      kind: 'fallback',
      why: 'the branch changes a file under .github/',
    });
    expect(bench.calls).toStrictEqual([]);
  });

  it('[CIX-12] a commit with no workflow file is not pushed, and a refused push falls back (invalid, exceptional)', async () => {
    const old = await answered({ holdsWorkflow: false });
    expect(old.answer).toMatchObject({
      why: 'the commit holds no .github/workflows/runner-gates.yml',
    });
    expect(pushesOf(old.bench)).toBe(0);
    const refused = await answered({
      tweak: (git) => {
        git.failNext('pushSha', 'denied', 'push-auth');
      },
    });
    expect(refused.answer).toStrictEqual({
      kind: 'fallback',
      why: 'the gate branch was not pushed: push-auth',
    });
  });

  it('[CIX-13] a paused or low budget falls back at once, and one lost read is tried again (exceptional)', async () => {
    const low = await answered({
      runs: [trackerFault({ class: 'rate-limited', refused: 'budget-low' })],
    });
    expect(low.answer?.kind).toBe('fallback');
    expect(pushesOf(low.bench)).toBe(0);
    const paused = await answered({
      runs: [[runRow()]],
      jobs: [trackerFault({ class: 'rate-limited', refused: 'paused' })],
    });
    expect(paused.answer?.kind).toBe('fallback');
    expect(paused.bench.clock.slept).toStrictEqual([]);
    const lost = await answered({
      runs: [[runRow()]],
      jobs: [trackerFault(), [jobRow([stepRow(STEP)])]],
    });
    expect(lost.answer).toMatchObject({ kind: 'ran', code: 0 });
    const down = await answered({ runs: [[runRow()]], jobs: [trackerFault()] });
    expect(down.answer).toStrictEqual({
      kind: 'fallback',
      why: 'the run cannot be read: gh: HTTP 502',
    });
    expect(down.bench.clock.slept).toHaveLength(2);
  });

  it('[CIX-14] a gate that the config does not list is not asked, and nothing is read or pushed (valid)', async () => {
    const { bench, answer } = await answered({ config: { ciGates: ['vocabulary'] } });
    expect(answer).toStrictEqual({ kind: 'not-asked' });
    expect(bench.calls).toStrictEqual([]);
    expect(bench.git.calls).toStrictEqual([]);
  });

  it('[CIX-15] a stopped run waits no longer, and a log that is lost or has no part of the gate falls back (exceptional)', async () => {
    const stopped = await answered({ runs: [[runRow()]] }, { stopped: () => true });
    expect(stopped.answer).toStrictEqual({ kind: 'fallback', why: 'the run is stopped' });
    for (const log of [trackerFault(), 'no mark in this text']) {
      const { answer } = await answered({
        runs: [[runRow()]],
        jobs: [[jobRow([stepRow(STEP, 'failure')])]],
        log,
      });
      expect(answer?.kind).toBe('fallback');
    }
  });

  it('[CIX-16] the end of the round always tries to delete the gate branch, also when this process started no run, a failed delete ends the round all the same, and a config with no CI gate deletes nothing (valid, exceptional)', async () => {
    const own = await answered({ runs: [[], [runRow()]], jobs: [[jobRow([stepRow(STEP)])]] });
    await run(own.bench.executor.close({ stage: 'green', issue: ISSUE }));
    expect(own.bench.deleted).toStrictEqual([BRANCH]);
    const restarted = ciBench();
    const closed = await run(restarted.executor.close({ stage: 'green', issue: ISSUE }));
    expect(closed.kind).toBe('ok');
    expect(restarted.deleted).toStrictEqual([BRANCH]);
    const off = ciBench({ config: { ciGates: [] } });
    await run(off.executor.close({ stage: 'green', issue: ISSUE }));
    expect(off.deleted).toStrictEqual([]);
  });

  it('[CIX-17] an older gate branch that refuses the push is deleted and the head is pushed once more, and a second refusal falls back (valid, exceptional)', async () => {
    const moved = await answered({
      runs: [[], [runRow()]],
      jobs: [[jobRow([stepRow(STEP)])]],
      tweak: (git) => {
        git.failNext('pushSha', 'fetch first', 'remote-moved');
      },
    });
    expect(moved.answer).toMatchObject({ kind: 'ran', code: 0 });
    expect(moved.bench.deleted).toStrictEqual([BRANCH]);
    expect(pushesOf(moved.bench)).toBe(2);
    const twice = await answered({
      tweak: (git) => {
        git.failNext('pushSha', 'fetch first', 'remote-moved');
        git.failNext('pushSha', 'fetch first', 'remote-moved');
      },
    });
    expect(twice.answer).toStrictEqual({
      kind: 'fallback',
      why: 'the gate branch was not pushed: remote-moved',
    });
    expect(pushesOf(twice.bench)).toBe(2);
  });

  it('[CIX-18] two gates of one item that ask at the same time share one push and one run (valid)', async () => {
    const bench = ciBench({
      config: { ciGates: ['lint-types', 'vocabulary'] },
      runs: [[], [], [runRow()]],
      jobs: [[jobRow([stepRow(STEP), stepRow('Runner gate vocabulary')])]],
    });
    const both = await Promise.all([
      asked(bench),
      asked(bench, { gate: 'vocabulary', step: 'vocabulary' }),
    ]);
    expect(both).toMatchObject([
      { kind: 'ran', code: 0, runId: 41 },
      { kind: 'ran', code: 0, runId: 41 },
    ]);
    expect(pushesOf(bench)).toBe(1);
  });

  it('[CIX-19] the step is found in the second job, and a failure needs only the end of its own job (valid, invalid)', async () => {
    const other = jobRow([stepRow('Runner gate lint-types-repository')], { id: 6, done: true });
    const second = await answered({ runs: [[runRow()]], jobs: [[other, jobRow([stepRow(STEP)])]] });
    expect(second.answer).toMatchObject({ kind: 'ran', code: 0, runId: 41 });
    const failed = await answered({
      runs: [[runRow()]],
      jobs: [[jobRow([], { id: 6, done: false }), jobRow([stepRow(STEP, 'failure')])]],
      log: LINT_RED_SECTION,
    });
    expect(failed.answer).toMatchObject({ kind: 'ran', code: 1, log: LINT_RED_LOG });
    const queued = await answered({
      runs: [[runRow()]],
      jobs: [
        [other, jobRow([], { done: false })],
        [other, jobRow([stepRow(STEP)])],
      ],
    });
    expect(queued.answer).toMatchObject({ kind: 'ran', code: 0 });
  });

  const VOCABULARY = { gate: 'vocabulary', step: 'vocabulary' };
  const jobReads = (bench: ReturnType<typeof ciBench>): number =>
    bench.calls.filter((call) => call.startsWith('jobs')).length;
  const BOTH_DONE = [jobRow([stepRow(STEP), stepRow('Runner gate vocabulary')])];

  it('[CIX-20] with shared reads the second gate takes its answer from the read of the first, also a failure (valid, invalid)', async () => {
    const bench = ciBench({
      runs: [[runRow()]],
      jobs: [BOTH_DONE],
      config: { shareReads: true },
    });
    expect(await asked(bench)).toMatchObject({ kind: 'ran', code: 0 });
    expect(await asked(bench, VOCABULARY)).toMatchObject({ kind: 'ran', code: 0, runId: 41 });
    expect(jobReads(bench)).toBe(1);
    const red = ciBench({
      runs: [[runRow()]],
      jobs: [[jobRow([stepRow(STEP, 'failure'), stepRow('Runner gate vocabulary')])]],
      log: LINT_RED_SECTION,
      config: { shareReads: true },
    });
    expect(await asked(red, VOCABULARY)).toMatchObject({ kind: 'ran', code: 0 });
    expect(await asked(red)).toMatchObject({ kind: 'ran', code: 1, log: LINT_RED_LOG });
    expect(jobReads(red)).toBe(1);
  });

  it('[CIX-21] a read that holds no answer yet is made again after the wait, and a lost read is not kept (valid, exceptional)', async () => {
    const open = [jobRow([stepRow(STEP), stepRow('Runner gate vocabulary', '')], { done: false })];
    const bench = ciBench({
      runs: [[runRow()]],
      jobs: [open, BOTH_DONE],
      config: { shareReads: true, pollSeconds: 20 },
    });
    expect(await asked(bench)).toMatchObject({ kind: 'ran', code: 0 });
    expect(await asked(bench, VOCABULARY)).toMatchObject({ kind: 'ran', code: 0 });
    expect(jobReads(bench)).toBe(2);
    expect(bench.clock.slept).toStrictEqual([20_000]);
    const lost = ciBench({
      runs: [[runRow()]],
      jobs: [trackerFault(), BOTH_DONE],
      config: { shareReads: true },
    });
    expect(await asked(lost)).toMatchObject({ kind: 'ran', code: 0 });
    expect(jobReads(lost)).toBe(2);
  });

  it('[CIX-22] without the key each gate reads the jobs for itself (valid)', async () => {
    const bench = ciBench({ runs: [[runRow()]], jobs: [BOTH_DONE] });
    await asked(bench);
    await asked(bench, VOCABULARY);
    expect(jobReads(bench)).toBe(2);
  });

  it('[CIX-23] the clean room takes the answer of its own step (valid, invalid)', async () => {
    const seed = { ...CLEAN_SEED, runs: [[], [runRow()]] };
    const passed = await answered({ ...seed, jobs: [[jobRow([stepRow(CLEAN_STEP)])]] }, CLEAN_ASK);
    expect(passed.answer).toMatchObject({ kind: 'ran', code: 0, source: 'started' });
    expect(pushesOf(passed.bench)).toBe(1);
    const log = 'runner-gate: clean-room\nrunner-gate-root: /ci/head\n/ci/head/a.ts:1 copies\n';
    const failed = await answered(
      { ...seed, jobs: [[jobRow([stepRow(CLEAN_STEP, 'failure')])]], log },
      CLEAN_ASK,
    );
    expect(failed.answer).toMatchObject({ code: 1, log: `${askOf().worktree}/a.ts:1 copies\n` });
  });

  it('[CIX-24] a commit whose workflow has no step for the clean room falls back at once, with no push and no read of GitHub (invalid)', async () => {
    const { bench, answer } = await answered({ config: CLEAN_SEED.config ?? {} }, CLEAN_ASK);
    expect(answer).toStrictEqual({
      kind: 'fallback',
      why: 'the .github/workflows/runner-gates.yml of the commit has no step for clean-room',
    });
    expect(bench.calls).toStrictEqual([]);
    expect(pushesOf(bench)).toBe(0);
    expect(bench.clock.slept).toStrictEqual([]);
  });

  it('[CIX-25] a run of the PR never answers the clean room, and a commit with no workflow file falls back (invalid, exceptional)', async () => {
    const reused = await answered({ ...CLEAN_SEED, runs: [[PR_RUN]] }, CLEAN_ASK);
    expect(reused.answer).toStrictEqual({
      kind: 'fallback',
      why: 'the run of the PR has no step that answers clean-room',
    });
    expect(reused.bench.clock.slept).toStrictEqual([]);
    const none = await answered({ ...CLEAN_SEED, holdsWorkflow: false }, CLEAN_ASK);
    expect(none.answer).toMatchObject({
      why: 'the commit holds no .github/workflows/runner-gates.yml',
    });
    expect(pushesOf(none.bench)).toBe(0);
  });

  const QUEUED = [jobRow([], { started: false, done: false })];
  const OPEN = [jobRow([stepRow(STEP, '')], { done: false }), ...QUEUED];
  const NOT_STARTED = 'no job of the workflow run started in time';
  const LATE = 'the workflow run is late';
  const TIMES = { startSeconds: 90, limitMinutes: 20, pollSeconds: 40 };

  it('[CIX-26] a run whose jobs all wait for a machine falls back after the start time with startNeedsJob, and only after the whole limit without it (exceptional)', async () => {
    const seed: CiSeed = { runs: [[runRow()]], jobs: [QUEUED] };
    const early = await answered({ ...seed, config: { ...TIMES, startNeedsJob: true } });
    expect(early.answer).toStrictEqual({ kind: 'fallback', why: NOT_STARTED, queued: true });
    expect(early.bench.clock.slept).toStrictEqual([40_000, 40_000, 40_000]);
    const old = await answered({ ...seed, config: TIMES });
    expect(old.answer).toStrictEqual({ kind: 'fallback', why: LATE, queued: true });
    expect(old.bench.clock.slept).toHaveLength(30);
  });

  it('[CIX-27] a run with one started job is awaited to its limit, and jobs that were never read are no proof of a queue (valid, exceptional)', async () => {
    const config = { ...TIMES, startNeedsJob: true };
    const passed = await answered({
      runs: [[runRow()]],
      jobs: [OPEN, OPEN, OPEN, OPEN, [jobRow([stepRow(STEP)])]],
      config,
    });
    expect(passed.answer).toMatchObject({ kind: 'ran', code: 0 });
    const unread = await answered({
      runs: [[runRow()]],
      jobs: [trackerFault(), trackerFault(), [jobRow([stepRow(STEP)])]],
      config: { ...config, startSeconds: 30 },
    });
    expect(unread.answer).toMatchObject({ kind: 'ran', code: 0 });
  });

  it('[CIX-28] a lost run that the runner started is cancelled once, also when two gates wait for it (valid)', async () => {
    const bench = ciBench({
      runs: [[], [runRow()]],
      jobs: [QUEUED],
      config: { ...TIMES, startNeedsJob: true, cancelLostRuns: true },
    });
    const both = await Promise.all([asked(bench), asked(bench, VOCABULARY)]);
    expect(both).toMatchObject([{ kind: 'fallback' }, { kind: 'fallback' }]);
    expect(bench.cancelled).toStrictEqual([41]);
    expect(bench.log.events).toMatchObject([
      { event: 'gate-remote-cancelled', detail: { issue: ISSUE, runId: 41, why: NOT_STARTED } },
    ]);
    const late = await answered({
      runs: [[runRow()]],
      jobs: [OPEN],
      config: { ...TIMES, cancelLostRuns: true },
    });
    expect(late.answer).toMatchObject({ kind: 'fallback', why: LATE });
    expect(late.bench.cancelled).toStrictEqual([41]);
  });

  it('[CIX-29] a cancel that fails is an event and the answer is the same, and a port that cannot cancel gives no event (exceptional)', async () => {
    const seed: CiSeed = {
      runs: [[runRow()]],
      jobs: [QUEUED],
      config: { ...TIMES, startNeedsJob: true, cancelLostRuns: true },
    };
    const lost = { kind: 'fallback', why: NOT_STARTED, queued: true };
    const failed = await answered({ ...seed, cancel: 'fails' });
    expect(failed.answer).toStrictEqual(lost);
    expect(failed.bench.log.events).toMatchObject([
      { event: 'gate-remote-cancel-failed', detail: { runId: 41, error: 'gh: HTTP 502' } },
    ]);
    const absent = await answered({ ...seed, cancel: 'absent' });
    expect(absent.answer).toStrictEqual(lost);
    expect(absent.bench.log.events).toStrictEqual([]);
  });

  it('[CIX-30] a run of the PR, a run that is not found, a run that answered and a config with no key are never cancelled (invalid)', async () => {
    const config = { ...TIMES, startNeedsJob: true, cancelLostRuns: true };
    const seeds: readonly CiSeed[] = [
      { runs: [[PR_RUN]], jobs: [QUEUED], config },
      { config },
      { runs: [[runRow()]], jobs: [[jobRow([stepRow(STEP, 'cancelled')])]], config },
      { runs: [[runRow()]], jobs: [[jobRow([stepRow(STEP)])]], config },
      { runs: [[runRow()]], jobs: [QUEUED], config: { ...TIMES, startNeedsJob: true } },
    ];
    const kinds: (string | undefined)[] = [];
    for (const seed of seeds) {
      const { bench, answer } = await answered(seed);
      kinds.push(answer?.kind);
      expect(bench.cancelled).toStrictEqual([]);
    }
    expect(kinds).toStrictEqual(['fallback', 'fallback', 'fallback', 'ran', 'fallback']);
  });

  it('[CIX-31] a gate that comes after the loss of its head falls back at once and is no new sign of a queue (invalid)', async () => {
    const bench = ciBench({ runs: [[runRow()]], jobs: [QUEUED], config: TIMES });
    expect(await asked(bench)).toMatchObject({ queued: true });
    expect(await asked(bench, VOCABULARY)).toStrictEqual({ kind: 'fallback', why: LATE });
  });
});
