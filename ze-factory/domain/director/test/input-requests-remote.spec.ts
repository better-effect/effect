import { fakeClock, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import type { WorkOrder } from '@better-effect/zf-model';
import type { RemoteAnswer, RemoteAsk, RequestExecutor } from '@better-effect/zf-ports';
import { answerRequests } from '@better-effect/zf-work-order';
import type { InputRequest, RequestContext } from '@better-effect/zf-work-order';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
  fakeGit,
  fakeTracker,
  sampleIssue,
  sampleOrder,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';

const ISSUE = 12;
const INPUTS = `${SAMPLE_RUN_DIR}/inputs`;
const MAIN = 'c'.repeat(40);
const OWN = '/main/.worktrees/red-12';
const REPORT = [
  '---',
  'tool: "@rstest/core@0.12.6"',
  '---',
  '## Summary',
  '```json',
  '{"status":"pass","counts":{"testFiles":1,"failedFiles":0,"tests":3,"failedTests":0}}',
  '```',
  '## Failures',
  'No test failures reported.',
  '',
].join('\n');

type Reply = (ask: RemoteAsk) => RemoteAnswer;

const passed: Reply = (ask) => ({
  kind: 'ran',
  runId: 41,
  ours: MAIN,
  theirs: ask.tree.theirs === undefined ? undefined : 'd'.repeat(40),
  units: ask.units.map((unit) => ({
    code: 0,
    note: undefined,
    cwd: unit.kind === 'spec' ? 'packages/a' : '.',
    line: unit.kind === 'spec' ? `node rstest run ${unit.path}` : `pnpm nx run ${unit.project}`,
    output: unit.kind === 'spec' ? REPORT : 'all good\n',
  })),
});
const refused: Reply = () => ({ kind: 'fallback', why: 'the workflow run is late' });

interface Seed {
  readonly reply?: Reply;
  readonly free?: number;
  readonly worktree?: boolean;
  readonly remote?: boolean;
  readonly abortAt?: number;
}

function bed(seed: Seed = {}) {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const asks: RemoteAsk[] = [];
  const controller = stopper();
  const executor: RequestExecutor = {
    free: () => seed.free ?? 4,
    run: (ask) =>
      op('fake-remote')(async () => {
        asks.push(ask);
        if (asks.length === seed.abortAt) controller.abort();
        return Promise.resolve((seed.reply ?? passed)(ask));
      }),
  };
  const files = memoryFolder({
    [`${OWN}/packages/a/test/x.spec.ts`]: 'spec',
    '/main/node_modules/@rstest/core/bin/rstest.js': 'bin',
  });
  const exec = scriptedExec({});
  const git = fakeGit({ remote: { 'issue-12': 'b'.repeat(40) } });
  const context: RequestContext = {
    tracker: fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: ISSUE, labels: ['stage:plan'], title: 'the item' })],
        pulls: [],
        comments: {},
      },
      clock,
    ),
    git,
    exec,
    files,
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    questionQueue: 730,
    markerTexts: MARKER_TEXTS,
    rows: [],
    signal: controller.signal,
    now: () => SAMPLE_TIME,
    record: () => recorded(),
    privateDir: '/private-run',
    orderSpeed: {
      nextQuestionCacheMs: 0,
      upfrontScratch: true,
      parallelRuns: true,
      requestSteps: ['install', 'build-lint'],
    },
    ...(seed.remote === false ? {} : { requestExecutor: executor }),
  };
  const order: WorkOrder = sampleOrder({
    state: seed.worktree === true ? 'red' : 'plan',
    runDir: SAMPLE_RUN_DIR,
    issue: { number: ISSUE, title: 'the item', url: 'https://example.test/12' },
    pull: null,
    worktree:
      seed.worktree === true
        ? { path: OWN, branch: 'issue-12', detached: false, baseSha: 'a' }
        : null,
  });
  const ask = async (requests: readonly InputRequest[]) =>
    valueOf(
      await run(
        answerRequests(
          context,
          {
            order,
            rounds: 0,
            pickPosted: true,
            claimed: sampleClaimed({ state: order.state, issue: ISSUE }),
          },
          requests,
        ),
      ),
    );
  const text = (name: string): string => files.texts.get(`${INPUTS}/${name}`) ?? '';
  return { ask, asks, exec, git, text, files };
}

const SPEC = 'packages/a/test/x.spec.ts';
const patched = (patch: string): InputRequest => ({
  kind: 'run-tests',
  specs: [SPEC],
  base: 'origin/main',
  patch,
});
const target = (project: string, patch?: string): InputRequest => ({
  kind: 'run-target',
  project,
  target: 'test',
  base: 'origin/main',
  ...(patch === undefined ? {} : { patch }),
});

describe('requests that run in CI: unit tests generated from this BDD description: Given the run requests of a session and an executor in CI, When the director answers, Then a request on a published commit runs there with no worktree and gives the same files as a local run (IRR-01), the requests with one tree share one run, a run has at most two targets, and other trees have their own (IRR-02), a base of the branch, a merge and a commit name their refs (IRR-03); When the request reads the worktree of the session, Then it stays on this machine (IRR-04); When CI gives no answer, has no free place, or the request is not valid, Then the local path answers (IRR-05 to IRR-07); When the run is stopped, Then no answer is written (IRR-08); When there is no executor, Then nothing changes (IRR-09)', () => {
  it('[IRR-01] a spec and a target on main run in CI, and no worktree and no command is made here (valid)', async () => {
    const b = bed();
    const out = await b.ask([patched('p1'), target('cli', 'p1')]);
    expect(out.kind).toBe('follow-up');
    expect(b.exec.calls).toStrictEqual([]);
    expect(b.git.calls.map((call) => call.method)).not.toContain('addWorktree');
    const report = b.text('test-report-r1.md');
    expect(report).toContain(
      `- ran on: a Linux machine of GitHub (run 41) at \`origin/main\`, at \`${MAIN}\`, with the patch of your request applied`,
    );
    expect(report).toContain('- exit code: 0');
    expect(report).toContain('- counts: 3 tests, 0 failed; 1 files, 0 failed');
    expect(b.text('test-runs/r1-1-x.spec.ts.log')).toBe(REPORT);
    expect(b.text('target-runs/r1-2-cli-test.log')).toContain('exit code: 0\n\nall good\n');
  });

  it('[IRR-02] one tree is one run with at most two targets, and another patch is another run (valid)', async () => {
    const b = bed();
    await b.ask([patched('p1'), target('a', 'p1'), target('b', 'p1'), target('c', 'p1')]);
    expect(b.asks.map((ask) => ask.units.length)).toStrictEqual([3, 1]);
    expect(new Set(b.asks.map((ask) => ask.index)).size).toBe(2);
    const other = bed();
    await other.ask([patched('p1'), patched('p2')]);
    expect(other.asks.map((ask) => ask.tree.patch)).toStrictEqual(['p1', 'p2']);
    expect(b.text('target-runs/r1-4-c-test.log')).toContain('exit code: 0');
  });

  it('[IRR-03] the branch and the merge with main name the refs of the main clone (valid)', async () => {
    const b = bed();
    await b.ask([
      { kind: 'run-tests', specs: [SPEC], base: 'issue-branch' },
      { kind: 'run-tests', specs: [SPEC], base: 'issue-branch-merged-with-main' },
    ]);
    expect(b.asks.map((ask) => ask.tree)).toStrictEqual([
      { ours: 'origin/issue-12' },
      { ours: 'origin/issue-12', theirs: 'origin/main' },
    ]);
    expect(b.text('test-report-r1-2.md')).toContain(`at \`${MAIN}\` merged with \`dddd`);
  });

  it('[IRR-04] a request on the worktree of the session never leaves this machine (invalid)', async () => {
    const b = bed({ worktree: true });
    await b.ask([{ kind: 'run-tests', specs: [SPEC] }]);
    expect(b.asks).toStrictEqual([]);
    expect(b.exec.calls.length).toBeGreaterThan(0);
  });

  it('[IRR-05] a request with no answer of CI runs on this machine (exceptional)', async () => {
    const b = bed({ reply: refused });
    await b.ask([patched('p1')]);
    expect(b.asks).toHaveLength(1);
    expect(b.git.calls.map((call) => call.method)).toContain('addWorktree');
    expect(b.text('test-report-r1.md')).toContain('a scratch worktree');
  });

  it('[IRR-06] with one free place the run with the most work goes to CI and the other stays here (valid)', async () => {
    const b = bed({ free: 1 });
    await b.ask([patched('p1'), target('cli', 'p2')]);
    expect(b.asks.map((ask) => ask.tree.patch)).toStrictEqual(['p2']);
    expect(b.text('test-report-r1.md')).toContain('a scratch worktree');
    const none = bed({ free: 0 });
    await none.ask([patched('p1')]);
    expect(none.asks).toStrictEqual([]);
  });

  it('[IRR-07] a refused spec path, a commit that is not on the branch and a proof patch that is not there are refused here (invalid)', async () => {
    const b = bed();
    await b.ask([
      { kind: 'run-tests', specs: ['../x.spec.ts'], base: 'origin/main' },
      { kind: 'run-tests', specs: [SPEC], at: 'abcdef1' },
      patched('inputs/plan-proof.patch'),
    ]);
    expect(b.asks).toStrictEqual([]);
    for (const name of ['test-report-r1.md', 'test-report-r1-2.md', 'test-report-r1-3.md']) {
      expect(b.text(name)).toContain('refused: ');
    }
  });

  it('[IRR-08] a stop during the run gives no answer (exceptional)', async () => {
    const b = bed({ abortAt: 1, reply: refused });
    expect((await b.ask([target('cli')])).kind).toBe('stopped');
    expect(b.exec.calls).toStrictEqual([]);
  });

  it('[IRR-09] with no executor each request runs on this machine as before (valid)', async () => {
    const b = bed({ remote: false });
    await b.ask([patched('p1')]);
    expect(b.asks).toStrictEqual([]);
    expect(b.text('test-report-r1.md')).toContain('a scratch worktree');
  });
});
