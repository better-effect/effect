import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { githubCiCancel, githubCiRuns, trackerPort } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';

const REPOSITORY = 'octo/repo';
const SHA = 'a'.repeat(40);
const RUN = {
  id: 41,
  path: '.github/workflows/runner-gates.yml',
  event: 'push',
  head_sha: SHA,
  head_branch: 'zf-gates/red/issue-7',
  head_repository: { full_name: REPOSITORY },
};
const JOB = {
  id: 7,
  head_sha: SHA,
  status: 'in_progress',
  steps: [
    { name: 'Set up job', status: 'completed', conclusion: 'success' },
    { name: 'Runner gate vocabulary', status: 'in_progress', conclusion: null },
  ],
};

function portOf(stdout: string) {
  const seen: string[] = [];
  const gh: GhRun = (args) => {
    seen.push(args.join(' '));
    return async () => Promise.resolve(ok(stdout));
  };
  const port = githubCiRuns({ run: gh, repository: REPOSITORY, trust: { trustedLogins: [] } });
  return { port, seen };
}

const NOW = 1_800_000_000_000;
const CLOCK = { now: () => NOW, sleep: async (): Promise<void> => Promise.resolve() };

function lowPort(remaining: number) {
  const count = { calls: 0 };
  const seen: string[] = [];
  const port = trackerPort({
    repository: REPOSITORY,
    trustedLogins: [],
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: '/bodies',
    now: () => NOW,
    budget: { cacheEntries: 5, reservePercent: 15 },
    exec: ({ args }) => {
      count.calls += 1;
      seen.push(args.join(' '));
      const head = [
        'HTTP/2.0 200 OK',
        'x-ratelimit-limit: 5000',
        `x-ratelimit-remaining: ${String(remaining)}`,
        `x-ratelimit-reset: ${String(NOW / 1000 + 600)}`,
        'x-ratelimit-resource: core',
      ];
      const stdout = `${head.join('\n')}\n\n`;
      return async () => Promise.resolve(ok({ code: 0, stdout, stderr: '' }));
    },
  });
  const { ciRuns } = port;
  if (ciRuns === undefined) expect.unreachable('the tracker port reads no CI run');
  return { ciRuns, count, seen };
}

describe('github ci runs: unit tests generated from this BDD description: Given the workflow runs of a commit on GitHub, When the runs and the jobs are read, Then each row keeps the sha, the workflow, the branch, the repository and the state of each step (GCR-01, GCR-02), a row with a missing field makes the read fail (GCR-03), a job that waits has no steps (GCR-04), the log of a job loses the job name, the time and the colors (GCR-05), and the reads of the tracker wait when the budget is low (GCR-06), and the must reads of the same port go on until the last part of the budget (GCR-07), a job has started only when a machine works on it or ended it (GCR-08), and the cancel of a run is a write that a low budget does not stop and a failed one gives its error (GCR-09)', () => {
  it('[GCR-01] the runs of a commit are read with its sha (valid)', async () => {
    const { port, seen } = portOf(`${JSON.stringify(RUN)}\n`);
    expect(await run(port.runsOf(SHA))).toMatchObject({
      kind: 'ok',
      value: [
        {
          id: 41,
          path: '.github/workflows/runner-gates.yml',
          event: 'push',
          headSha: SHA,
          headBranch: 'zf-gates/red/issue-7',
          headRepository: REPOSITORY,
        },
      ],
    });
    expect(seen).toStrictEqual([
      `api repos/octo/repo/actions/runs?head_sha=${SHA}&per_page=100 --jq .workflow_runs[]`,
    ]);
  });

  it('[GCR-02] the steps of a job keep their state and conclusion (valid)', async () => {
    const { port } = portOf(JSON.stringify(JOB));
    expect(await run(port.jobsOf(41))).toMatchObject({
      kind: 'ok',
      value: [
        {
          id: 7,
          headSha: SHA,
          done: false,
          steps: [
            { name: 'Set up job', done: true, conclusion: 'success' },
            { name: 'Runner gate vocabulary', done: false, conclusion: '' },
          ],
        },
      ],
    });
  });

  it('[GCR-03] a run with no sha and a job with a broken step fail the read (invalid)', async () => {
    const run1 = portOf(JSON.stringify({ ...RUN, head_sha: null }));
    expect((await run(run1.port.runsOf(SHA))).kind).toBe('failure');
    const job1 = portOf(JSON.stringify({ ...JOB, steps: [{ name: 'x' }] }));
    expect((await run(job1.port.jobsOf(41))).kind).toBe('failure');
    expect((await run(portOf('not json').port.jobsOf(41))).kind).toBe('failure');
  });

  it('[GCR-04] a job that waits for a machine has no steps, and a fork that is gone has no repository (exceptional)', async () => {
    const job = portOf(JSON.stringify({ ...JOB, status: 'queued', steps: undefined }));
    expect(await run(job.port.jobsOf(41))).toMatchObject({ value: [{ done: false, steps: [] }] });
    const gone = portOf(JSON.stringify({ ...RUN, head_repository: null }));
    expect(await run(gone.port.runsOf(SHA))).toMatchObject({ value: [{ headRepository: '' }] });
  });

  it('[GCR-05] the log of a job holds only the text of each line (valid)', async () => {
    const red = `${String.fromCodePoint(27)}[31mbad${String.fromCodePoint(27)}[0m`;
    const { port, seen } = portOf(
      `Runner gates\tstep\t2026-12-24T22:00:00.1234567Z runner-gate: vocabulary\nRunner gates\tstep\t2026-12-24T22:00:01.1234567Z ${red}`,
    );
    expect(await run(port.jobLog(7))).toMatchObject({ value: 'runner-gate: vocabulary\nbad' });
    expect(seen).toStrictEqual(['run view --job 7 -R octo/repo --log-failed']);
  });

  it('[GCR-06] the reads are of low value, so they are refused with no call while the budget is low (exceptional)', async () => {
    const { ciRuns, count } = lowPort(10);
    await run(ciRuns.runsOf(SHA), {}, { clock: CLOCK });
    expect(count.calls).toBe(1);
    const second = await run(ciRuns.runsOf(SHA), {}, { clock: CLOCK });
    expect(second).toMatchObject({ kind: 'failure', error: { refused: 'budget-low' } });
    expect(count.calls).toBe(1);
  });

  it('[GCR-07] a must read goes on under the reserve, and it too is refused in the last part of the budget (valid, exceptional)', async () => {
    const slow = lowPort(600);
    await run(slow.ciRuns.runsOf(SHA), {}, { clock: CLOCK });
    expect(await run(slow.ciRuns.runsOf(SHA), {}, { clock: CLOCK })).toMatchObject({
      kind: 'failure',
      error: { refused: 'budget-low' },
    });
    const { must } = slow.ciRuns;
    if (must === undefined) expect.unreachable('the port has no must reads');
    expect((await run(must.runsOf(SHA), {}, { clock: CLOCK })).kind).toBe('ok');
    expect(slow.count.calls).toBe(2);
    const last = lowPort(10);
    await run(last.ciRuns.runsOf(SHA), {}, { clock: CLOCK });
    expect(
      await run(last.ciRuns.must?.runsOf(SHA) ?? last.ciRuns.runsOf(SHA), {}, { clock: CLOCK }),
    ).toMatchObject({
      kind: 'failure',
      error: { refused: 'budget-low' },
    });
    expect(last.count.calls).toBe(1);
  });

  it('[GCR-08] only a job in progress or a job that ended has started (valid, invalid)', async () => {
    for (const [status, started] of [
      ['in_progress', true],
      ['completed', true],
      ['queued', false],
      ['waiting', false],
      ['pending', false],
    ] as const) {
      const { port } = portOf(JSON.stringify({ ...JOB, status }));
      expect(await run(port.jobsOf(41))).toMatchObject({ value: [{ started }] });
    }
  });

  it('[GCR-09] the cancel of a run is one POST that goes on under a low budget, and a refused one is a failure (valid, exceptional)', async () => {
    const { ciRuns, count, seen } = lowPort(10);
    await run(ciRuns.runsOf(SHA), {}, { clock: CLOCK });
    const { cancelRun } = ciRuns;
    if (cancelRun === undefined) expect.unreachable('the port cannot cancel a run');
    expect((await run(cancelRun(41), {}, { clock: CLOCK })).kind).toBe('ok');
    expect(count.calls).toBe(2);
    expect(seen[1]).toContain('-X POST');
    expect(seen[1]).toContain('repos/octo/repo/actions/runs/41/cancel');
    const refused: GhRun = (_args, { write }) => {
      const error = new TrackerError({
        message: 'gh: HTTP 409',
        class: 'invalid-transition',
        status: 409,
        write,
      });
      return async () => Promise.resolve(err(error));
    };
    const cancel = githubCiCancel({
      run: refused,
      repository: REPOSITORY,
      trust: { trustedLogins: [] },
    });
    expect(await run(cancel(41))).toMatchObject({
      kind: 'failure',
      error: { status: 409, write: true },
    });
  });
});
