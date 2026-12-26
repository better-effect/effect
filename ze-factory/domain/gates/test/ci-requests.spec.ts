import { describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_REQUEST_EXECUTOR, TrackerError } from '@better-effect/zf-model';
import type { RequestExecutorConfig } from '@better-effect/zf-model';
import type { CiJob, CiRun, RemoteAsk, TreeCommit } from '@better-effect/zf-ports';
import { FAKE_SHA, SAMPLE_REPOSITORY, fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { ciRequests, requestBranchOf } from '../src/ci-requests.ts';
import type { RequestNote } from '../src/ci-requests.ts';
import { jobRow, movingClock, runRow, stepRow, trackerFault } from './support/ci-bench.ts';

const BASE = 'b'.repeat(40);
const BRANCH = 'zf-tests/ada/ada-box/worker-9/1/issue-824';
const CONFIG: RequestExecutorConfig = { ...DEFAULT_REQUEST_EXECUTOR, kind: 'ci', maxRuns: 1 };
const LOG = [
  'runner-test-root: /home/runner/work/effect/effect',
  'runner-test-begin: 1 . pnpm nx run cli:test',
  '| all good',
  'runner-test-end: 1 0',
].join('\n');
const STEP = 'Runner tests';

interface Seed {
  readonly runs?: readonly (readonly CiRun[] | TrackerError)[];
  readonly jobs?: readonly (readonly CiJob[] | TrackerError)[];
  readonly log?: string | TrackerError;
  readonly commit?: TreeCommit;
  readonly holdsWorkflow?: boolean;
  readonly changed?: string;
  readonly tweak?: (git: FakeGit) => void;
}

const testRun = (patch: Partial<CiRun> = {}): CiRun =>
  runRow({ path: CONFIG.workflow, headBranch: BRANCH, ...patch });
const DONE: readonly CiJob[] = [jobRow([stepRow(STEP)])];

function bench(seed: Seed = {}) {
  const calls: string[] = [];
  const notes: RequestNote[] = [];
  const count = { runs: 0, jobs: 0 };
  const reply = <A>(
    list: readonly (A | TrackerError)[],
    at: number,
    none: A,
  ): Op<A, TrackerError> =>
    op<{ errors: TrackerError }>('fake-reply')(async (ctx) => {
      const found = list[Math.min(at, list.length - 1)] ?? none;
      return Promise.resolve(found instanceof TrackerError ? ctx.fail(found) : found);
    });
  const git = fakeGit({
    files: seed.holdsWorkflow === false ? {} : { [`${FAKE_SHA}:${CONFIG.workflow}`]: 'name: x' },
    diff: seed.changed ?? 'packages/a/src/a.ts',
    treeCommit: seed.commit ?? { kind: 'made', sha: FAKE_SHA, ours: BASE, theirs: undefined },
  });
  seed.tweak?.(git);
  const executor = ciRequests({
    ci: {
      runsOf: () => reply(seed.runs ?? [[testRun()]], count.runs++, []),
      jobsOf: () => reply(seed.jobs ?? [DONE], count.jobs++, []),
    },
    texts: {
      jobText: (id) => {
        calls.push(`text ${String(id)}`);
        return reply([seed.log ?? LOG], 0, '');
      },
    },
    git,
    mainClone: '/main',
    deleteRef: (ref) => async () => {
      calls.push(`delete ${ref}`);
      return Promise.resolve(ok('deleted' as const));
    },
    repository: SAMPLE_REPOSITORY,
    config: CONFIG,
    note: (note) => notes.push(note),
  });
  return { executor, git, calls, notes, clock: movingClock(), count };
}

const ASK: RemoteAsk = {
  agentId: 'ada/ada-box/worker-9',
  issue: 824,
  index: 1,
  tree: { ours: 'origin/main', patch: 'the patch' },
  website: false,
  units: [{ kind: 'target', project: 'cli', target: 'test' }],
  stopped: () => false,
};

async function answered(seed: Seed = {}, patch: Partial<RemoteAsk> = {}) {
  const b = bench(seed);
  const done = await run(b.executor.run({ ...ASK, ...patch }), {}, { clock: b.clock });
  return { ...b, answer: done.kind === 'ok' ? done.value : undefined };
}

async function whyOf(seed: Seed, patch: Partial<RemoteAsk> = {}): Promise<string> {
  const { answer } = await answered(seed, patch);
  return answer?.kind === 'fallback' ? answer.why : 'no fallback';
}

describe('the CI executor of session requests: unit tests generated from this BDD description: Given a tree and the runs that a session asked for, When the director sends them to CI, Then it pushes one commit to a test branch, reads the log of the finished job and deletes the branch (CRQ-01, CRQ-02); When the tree cannot be made, changes .github, holds no workflow or cannot be pushed, Then the answer is a fallback and no run is awaited (CRQ-03, CRQ-04); When a run is of another sha, workflow, branch, event or repository, Then it is never used (CRQ-05); When the run is late, fails before the tests, has a log that is not whole or cannot be read, Then the answer is a fallback (CRQ-06, CRQ-07); When the runs of the runner are at the limit, Then the next one is a fallback at once, and a place is free again after a run (CRQ-08); When the run is stopped or the agent id has other characters, Then the wait ends and the branch name stays safe (CRQ-09, CRQ-10)', () => {
  it('[CRQ-01] a finished job gives the runs of the log and the shas of the tree (valid)', async () => {
    const { answer, git, calls, notes } = await answered({
      runs: [[], [testRun()]],
      jobs: [[jobRow([stepRow(STEP, '')], { done: false })], DONE],
    });
    expect(answer).toStrictEqual({
      kind: 'ran',
      runId: 41,
      ours: BASE,
      theirs: undefined,
      units: [
        { code: 0, note: undefined, cwd: '.', line: 'pnpm nx run cli:test', output: 'all good\n' },
      ],
    });
    expect(git.calls.find((call) => call.method === 'treeCommit')?.args).toStrictEqual([
      {
        ours: 'origin/main',
        patch: 'the patch',
        message: 'runner tests of issue 824\n\nrunner-test: 1 target cli test\n',
      },
    ]);
    expect(git.shaPushes).toStrictEqual([{ sha: FAKE_SHA, branch: BRANCH }]);
    expect(calls).toStrictEqual(['text 7', `delete ${BRANCH}`]);
    expect(notes).toMatchObject([
      { event: 'request-remote-ended', detail: { issue: 824, units: 1, runId: 41 } },
    ]);
  });

  it('[CRQ-02] an older branch that refuses the push is deleted and the commit is pushed once more (valid)', async () => {
    const { answer, calls } = await answered({
      tweak: (git) => {
        git.failNext('pushSha', '', 'remote-moved');
      },
    });
    expect(answer?.kind).toBe('ran');
    expect(calls).toStrictEqual([`delete ${BRANCH}`, 'text 7', `delete ${BRANCH}`]);
  });

  it('[CRQ-03] a tree that cannot be made is a fallback with nothing pushed (invalid)', async () => {
    const refused = await answered({ commit: { kind: 'refused', why: 'patch failed: a.ts:1' } });
    expect(refused.answer).toStrictEqual({
      kind: 'fallback',
      why: 'the tree cannot be made: patch failed: a.ts:1',
    });
    expect(refused.git.shaPushes).toStrictEqual([]);
    expect(refused.calls).toStrictEqual([]);
    expect(refused.notes).toMatchObject([{ event: 'request-remote-fallback' }]);
    expect(await whyOf({ commit: { kind: 'conflict', files: ['a.ts'] } })).toBe(
      'the merge of main has conflicts',
    );
  });

  it('[CRQ-04] a change of .github, no workflow file and a refused push are fallbacks (invalid, exceptional)', async () => {
    expect(await whyOf({ changed: 'a.ts\n.github/actions/setup/action.yml' })).toBe(
      'the tree changes a file under .github/',
    );
    expect(await whyOf({ changed: String.raw`".github/workflows/a\"b.yml"` })).toBe(
      'the tree changes a file under .github/',
    );
    expect(await whyOf({ holdsWorkflow: false })).toBe(`the commit holds no ${CONFIG.workflow}`);
    expect(
      await whyOf({
        tweak: (git) => {
          git.failNext('pushSha', '', 'push-auth');
        },
      }),
    ).toBe('the test branch was not pushed: push-auth');
  });

  it('[CRQ-05] a run of another sha, workflow, branch, event or repository is never read (invalid)', async () => {
    const others: readonly Partial<CiRun>[] = [
      { headSha: 'e'.repeat(40) },
      { path: '.github/workflows/runner-gates.yml' },
      { headBranch: 'issue-824' },
      { event: 'pull_request' },
      { headRepository: 'mallory/effect' },
    ];
    for (const other of others) {
      expect(await whyOf({ runs: [[testRun(other)]] })).toBe('no workflow run started in time');
    }
    expect(await whyOf({ jobs: [[jobRow([stepRow(STEP)], { headSha: 'e'.repeat(40) })]] })).toBe(
      'the run 41 has no finished tests',
    );
  });

  it('[CRQ-06] a late run and a job that failed before the tests are fallbacks, and the branch goes (invalid)', async () => {
    const late = await answered({ jobs: [[jobRow([], { done: false })]] });
    expect(late.answer).toMatchObject({ kind: 'fallback', why: 'the workflow run is late' });
    expect(late.calls).toStrictEqual([`delete ${BRANCH}`]);
    expect(await whyOf({ jobs: [[jobRow([stepRow(STEP, 'skipped')])]] })).toBe(
      'the run 41 has no finished tests',
    );
  });

  it('[CRQ-07] a log that is not whole or cannot be read is a fallback (exceptional)', async () => {
    expect(await whyOf({ log: LOG.replace('runner-test-end: 1 0', '') })).toBe(
      'the log of run 41 is not whole',
    );
    expect(await whyOf({ log: trackerFault() })).toContain('the run cannot be read');
    expect(await whyOf({ runs: [trackerFault({ refused: 'budget-low' })] })).toContain(
      'the run cannot be read',
    );
  });

  it('[CRQ-08] a run over the limit is a fallback at once, and the place is free after the run (valid, invalid)', async () => {
    const b = bench();
    expect(b.executor.free()).toBe(1);
    const both = await Promise.all(
      [ASK, { ...ASK, index: 2 }].map(async (ask) =>
        run(b.executor.run(ask), {}, { clock: b.clock }),
      ),
    );
    expect(both.map((one) => (one.kind === 'ok' ? one.value : undefined))).toMatchObject([
      { kind: 'ran' },
      { kind: 'fallback', why: 'too many runs' },
    ]);
    expect(b.executor.free()).toBe(1);
  });

  it('[CRQ-09] a stopped run is not awaited (exceptional)', async () => {
    expect(await whyOf({ runs: [[]] }, { stopped: () => true })).toBe('the run is stopped');
  });

  it('[CRQ-10] the branch name keeps only letters, digits, lines and three parts (valid, invalid)', () => {
    expect(requestBranchOf(ASK)).toBe(BRANCH);
    expect(requestBranchOf({ ...ASK, agentId: 'a..b/c d/e.lock' })).toBe(
      'zf-tests/a--b/c-d/e-lock/1/issue-824',
    );
    expect(requestBranchOf({ ...ASK, agentId: '../x' })).toBe('zf-tests/x--/x/x/1/issue-824');
  });
});
