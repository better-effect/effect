import { fakeClock, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { answerRequests } from '@better-effect/zf-work-order';
import type {
  Answered,
  InputRequest,
  RequestContext,
  RequestRun,
} from '@better-effect/zf-work-order';
import { HOOK_FILE } from '@better-effect/zf-worktrees';
import { GitError, serialLock } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeTracker,
  sampleIssue,
  sampleOrder,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed, ScriptedExec, Stopper } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';

const INPUTS = `${SAMPLE_RUN_DIR}/inputs`;
const TREE = '/main/.worktrees/red-12';
const SPEC = 'packages/kernel/test/a.spec.ts';
const SHA = 'd'.repeat(40);
const RSTEST = '/main/node_modules/@rstest/core/bin/rstest.js';
const COMMAND = `node ${RSTEST} run --reporter=md --passWithNoTests=false test/a.spec.ts`;
const REPORT = [
  '# Rstest Test Execution Report',
  '## Summary',
  '```json',
  JSON.stringify({ counts: { tests: 1, failedTests: 0, testFiles: 1, failedFiles: 0 } }),
  '```',
].join('\n');
const PATCH = 'diff --git a/x b/x\n';

interface Seed {
  readonly git?: GitSeed;
  readonly stdout?: Readonly<Record<string, string>>;
  readonly codes?: Readonly<Record<string, readonly number[]>>;
  readonly rounds?: number;
  readonly abort?: boolean;
  readonly worktree?: boolean;
}

interface Bed {
  readonly context: RequestContext;
  readonly runOf: RequestRun;
  readonly git: FakeGit;
  readonly files: MemoryFolder;
  readonly exec: ScriptedExec;
  readonly controller: Stopper;
  readonly rounds: number[];
}

function bed(seed: Seed = {}): Bed {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12, labels: ['stage:red-review'], title: 'the item' })],
    },
    clock,
  );
  const git = fakeGit({
    remote: { 'issue-12': 'b'.repeat(40), [SHA]: SHA, [SHA.slice(0, 12)]: SHA },
    commitLists: { [`/main|origin/issue-12|origin/main|false`]: [SHA] },
    heads: { [TREE]: 'a'.repeat(40) },
    ...seed.git,
  });
  const files = memoryFolder({
    [`${TREE}/${SPEC}`]: 'spec',
    [`${TREE}/packages/kernel/package.json`]: '{}',
    [RSTEST]: 'bin',
  });
  const controller = stopper();
  const exec = scriptedExec(seed.codes ?? {}, {
    stdout: { [COMMAND]: REPORT, ...seed.stdout },
    onCall: (input) => {
      if (input.args.join(' ') === 'run prepare')
        files.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
      if (seed.abort === true) controller.abort();
    },
  });
  const rounds: number[] = [];
  const context: RequestContext = {
    tracker,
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
    record: (patch) => {
      if (patch.rounds !== undefined) rounds.push(patch.rounds);
      return recorded();
    },
  };
  const runOf: RequestRun = {
    order: sampleOrder({
      state: 'red-review',
      runDir: SAMPLE_RUN_DIR,
      issue: { number: 12, title: 'the item', url: 'https://example.test/12' },
      pull: null,
      worktree:
        seed.worktree === false ? null : { path: TREE, branch: null, detached: true, baseSha: 'a' },
    }),
    rounds: seed.rounds ?? 0,
    pickPosted: true,
    claimed: sampleClaimed({ state: 'red-review', issue: 12 }),
  };
  return { context, runOf, git, files, exec, controller, rounds };
}

async function answer(b: Bed, requests: readonly InputRequest[]): Promise<Answered> {
  return valueOf(await run(answerRequests(b.context, b.runOf, requests)));
}

const text = (b: Bed, name: string): string => b.files.texts.get(`${INPUTS}/${name}`) ?? '';
const adds = (b: Bed): unknown[] =>
  b.git.calls.filter((call) => call.method === 'addWorktree').map((call) => call.args);

describe('run requests: unit tests generated from this BDD description: Given a red review order, fakes for git, exec and the run folder, and the requests run-tests and run-target, When answerRequests answers them, Then a spec runs in the worktree of the order and its report and log are written and named in the follow-up (ADRR-01), a patch is applied in a scratch worktree and a patch that does not apply is refused (ADRR-02, ADRR-03), a commit at is run in a scratch worktree of that commit and a commit that is not on the branch is refused (ADRR-04, ADRR-05), a bad spec path is refused with no run (ADRR-06), a target of a listed project runs and an unknown, unlisted or badly named project is refused (ADRR-07, ADRR-08, ADRR-09), two requests of one round get their own files (ADRR-10), a round counts as an input round and the sixth is refused (ADRR-11), an order with no worktree runs in a scratch worktree (ADRR-12), a stop ends as stopped (ADRR-13), a base runs the specs in a scratch worktree of that base and a merge with conflicts refuses the run (ADRR-14, ADRR-15)', () => {
  it('[ADRR-01] a run-tests request runs the spec in the worktree of the order and names the report and the log in the follow-up (valid)', async () => {
    const b = bed();
    const out = await answer(b, [{ kind: 'run-tests', specs: [SPEC] }]);
    expect(out.kind).toBe('follow-up');
    expect(b.exec.calls).toHaveLength(1);
    expect(b.exec.calls[0]?.cwd).toBe(`${TREE}/packages/kernel`);
    expect(text(b, 'test-report-r1.md')).toContain(`## 1. \`${SPEC}\``);
    expect(text(b, 'test-report-r1.md')).toContain('the worktree of your order');
    expect(text(b, 'test-runs/r1-1-a.spec.ts.log')).toContain('Rstest Test Execution Report');
    const names =
      out.kind === 'follow-up' && out.cause.kind === 'inputs'
        ? out.cause.files.map((f) => f.name)
        : [];
    expect(names).toStrictEqual(['test-report-r1.md', 'test-runs/r1-1-a.spec.ts.log']);
    expect(adds(b)).toHaveLength(0);
  });

  it('[ADRR-02] a patch is applied through the git adapter in a scratch worktree and never in the worktree of the order (valid)', async () => {
    const b = bed();
    await answer(b, [{ kind: 'run-tests', specs: [SPEC], patch: PATCH }]);
    const applied = b.git.calls.filter((call) => call.method === 'applyPatch');
    expect(applied.map((call) => call.args[2] === true)).toStrictEqual([false, true]);
    expect(applied[0]?.args[1]).toBe(PATCH);
    const where = JSON.stringify(applied[0]?.args[0]);
    expect(where).toContain('/scratch/');
    expect(where).not.toContain(TREE);
    expect(adds(b)).toHaveLength(1);
  });

  it('[ADRR-17] a patch that names inputs/plan-proof.patch applies the text of that input, and with no such input the request is refused and nothing runs (valid, invalid)', async () => {
    const named = {
      kind: 'run-tests' as const,
      specs: [SPEC],
      patch: 'inputs/plan-proof.patch',
    };
    const b = bed();
    b.files.texts.set(`${SAMPLE_RUN_DIR}/inputs/plan-proof.patch`, PATCH);
    await answer(b, [named]);
    const applied = b.git.calls.filter((call) => call.method === 'applyPatch');
    expect(applied.map((call) => call.args[1])).toStrictEqual([PATCH, PATCH]);
    expect(text(b, 'test-report-r1.md')).toContain('with the patch of your request applied');
    const bare = bed();
    await answer(bare, [named]);
    expect(text(bare, 'test-report-r1.md')).toContain(
      'refused: this order has no `inputs/plan-proof.patch`',
    );
    expect(bare.exec.calls).toHaveLength(0);
  });

  it('[ADRR-03] a patch that does not apply is refused, the spec does not run, and the file says why (invalid)', async () => {
    const b = bed();
    b.git.failNext('applyPatch', 'patch failed', 'does not apply');
    const out = await answer(b, [{ kind: 'run-tests', specs: [SPEC], patch: PATCH }]);
    expect(b.exec.calls.filter((call) => call.command === 'node')).toHaveLength(0);
    expect(text(b, 'test-report-r1.md')).toContain('refused: the patch does not apply');
    expect(
      out.kind === 'follow-up' && out.cause.kind === 'inputs' ? out.cause.failed : [],
    ).toHaveLength(1);
  });

  it('[ADRR-04] at names a commit of the branch: the specs run in a scratch worktree at that commit (valid)', async () => {
    const b = bed();
    await answer(b, [{ kind: 'run-tests', specs: [SPEC], at: SHA.slice(0, 12) }]);
    expect(JSON.stringify(adds(b))).toContain(SHA);
    expect(text(b, 'test-report-r1.md')).toContain(`at \`${SHA}\``);
  });

  it('[ADRR-05] at names a commit that is not on the branch: refused, nothing runs (invalid)', async () => {
    const b = bed();
    b.git.failNext('revParse', 'unknown revision');
    await answer(b, [{ kind: 'run-tests', specs: [SPEC], at: 'e'.repeat(12) }]);
    expect(text(b, 'test-report-r1.md')).toContain('is no commit of the branch');
    expect(b.exec.calls).toHaveLength(0);
  });

  it('[ADRR-16] at names the head of the worktree of the order, which no remote branch holds yet: the specs run in that worktree and no scratch worktree is made; a shorter word than 7 characters is refused (valid, invalid)', async () => {
    const b = bed();
    await answer(b, [{ kind: 'run-tests', specs: [SPEC], at: 'a'.repeat(40) }]);
    expect(adds(b)).toHaveLength(0);
    expect(b.exec.calls.filter((call) => call.command === 'node')).toHaveLength(1);
    expect(text(b, 'test-report-r1.md')).not.toContain('refused');
    const short = bed();
    await answer(short, [{ kind: 'run-tests', specs: [SPEC], at: 'a'.repeat(6) }]);
    expect(text(short, 'test-report-r1.md')).toContain('refused');
  });

  it('[ADRR-06] a spec path with .., an absolute path, an option word, a non-spec file and 11 specs are refused with the allowed text and no run (invalid, exceptional)', async () => {
    for (const bad of ['../a.spec.ts', '/etc/a.spec.ts', '--help', 'src/a.ts']) {
      const b = bed();
      await answer(b, [{ kind: 'run-tests', specs: [bad] }]);
      expect(text(b, 'test-report-r1.md')).toContain('refused:');
      expect(text(b, 'test-report-r1.md')).toContain('`run-tests` names 1 to 10 spec paths');
      expect(b.exec.calls).toHaveLength(0);
    }
    const many = bed();
    await answer(many, [
      {
        kind: 'run-tests',
        specs: Array.from({ length: 11 }, (_, at) => `p/${String(at)}.spec.ts`),
      },
    ]);
    expect(text(many, 'test-report-r1.md')).toContain('11 specs are named');
  });

  it('[ADRR-07] a target of a listed project runs with pnpm nx run and its log is written (valid)', async () => {
    const b = bed({
      stdout: {
        'pnpm nx show projects': '["kernel","core"]',
        'pnpm nx run kernel:lint --output-style=static': 'all good',
      },
    });
    await answer(b, [{ kind: 'run-target', target: 'lint', project: 'kernel' }]);
    const log = text(b, 'target-runs/r1-1-kernel-lint.log');
    expect(log).toContain('$ pnpm nx run kernel:lint --output-style=static');
    expect(log).toContain('exit code: 0');
    expect(log).toContain('all good');
    const call = b.exec.calls.find((item) => item.args.includes('kernel:lint'));
    expect(call?.cwd).toBe(TREE);
    expect(call?.env?.['GH_TOKEN']).toBeUndefined();
  });

  it('[ADRR-08] a project that Nx does not list is refused with the list of names and nothing runs (invalid)', async () => {
    const b = bed({ stdout: { 'pnpm nx show projects': 'kernel\ncore\n' } });
    await answer(b, [{ kind: 'run-target', target: 'test', project: 'nope' }]);
    const file = text(b, 'target-runs/r1-1-nope-test.log');
    expect(file).toContain('refused: Nx has no project nope. The projects are: kernel, core.');
    expect(b.exec.calls.filter((call) => call.args.includes('nope:test'))).toHaveLength(0);
  });

  it('[ADRR-09] a project list that cannot be read, a target outside the closed list and a bad project name are refused (exceptional, invalid)', async () => {
    const down = bed({ codes: { 'pnpm nx show projects': [1] } });
    await answer(down, [{ kind: 'run-target', target: 'test', project: 'kernel' }]);
    expect(text(down, 'target-runs/r1-1-kernel-test.log')).toContain('cannot be read');
    const odd = bed();
    await answer(odd, [{ kind: 'run-target', target: 'test', project: 'Bad Name' }]);
    expect(text(odd, 'target-runs/r1-1-Bad Name-test.log')).toContain(
      'Bad Name: not a project name',
    );
    expect(odd.exec.calls).toHaveLength(0);
  });

  it('[ADRR-10] two run-tests requests of one round write two reports with their own logs (valid)', async () => {
    const b = bed();
    await answer(b, [
      { kind: 'run-tests', specs: [SPEC] },
      { kind: 'run-tests', specs: [SPEC] },
    ]);
    expect(text(b, 'test-report-r1.md')).not.toBe('');
    expect(text(b, 'test-report-r1-2.md')).not.toBe('');
    expect(text(b, 'test-runs/r1-2-1-a.spec.ts.log')).not.toBe('');
  });

  it('[ADRR-11] the request counts as an input round, and the sixth round fails (valid, invalid)', async () => {
    const b = bed();
    await answer(b, [{ kind: 'run-tests', specs: [SPEC] }]);
    expect(b.rounds).toStrictEqual([1]);
    const late = bed({ rounds: 5 });
    const out = await answer(late, [{ kind: 'run-tests', specs: [SPEC] }]);
    expect(out.kind).toBe('failed');
    expect(late.exec.calls).toHaveLength(0);
  });

  it('[ADRR-12] an order with no worktree runs the spec in a scratch worktree of origin/main (valid)', async () => {
    const b = bed({ worktree: false });
    const out = await answer(b, [{ kind: 'run-tests', specs: [SPEC] }]);
    expect(out.kind).toBe('follow-up');
    expect(adds(b)).toHaveLength(1);
    expect(JSON.stringify(adds(b))).toContain('origin/main');
  });

  it('[ADRR-13] a stop during a run ends the answer as stopped and writes no follow-up (exceptional)', async () => {
    const b = bed({ abort: true });
    const out = await answer(b, [{ kind: 'run-tests', specs: [SPEC] }]);
    expect(out).toStrictEqual({ kind: 'stopped' });
  });

  it('[ADRR-14] base names the base of a scratch worktree: the specs run there, and at with base is refused (valid, invalid)', async () => {
    const b = bed();
    await answer(b, [{ kind: 'run-tests', specs: [SPEC], base: 'issue-branch-merged-with-main' }]);
    expect(b.git.calls.some((call) => call.method === 'mergedCommit')).toBe(true);
    expect(b.git.calls.some((call) => call.method === 'merge')).toBe(false);
    expect(adds(b)).toHaveLength(1);
    expect(text(b, 'test-report-r1.md')).toContain('a scratch worktree');
    const both = bed();
    await answer(both, [{ kind: 'run-tests', specs: [SPEC], base: 'issue-branch', at: SHA }]);
    expect(text(both, 'test-report-r1.md')).toContain('at and base go not together');
    expect(both.exec.calls).toHaveLength(0);
  });

  it('[ADRR-15] a merge of main that stops with conflicts refuses the run and names the files (exceptional)', async () => {
    const b = bed({
      git: {
        mergedCommits: {
          'origin/issue-12|origin/main': { sha: 'd'.repeat(40), conflicts: ['packages/a.ts'] },
        },
      },
    });
    await answer(b, [{ kind: 'run-tests', specs: [SPEC], base: 'issue-branch-merged-with-main' }]);
    expect(text(b, 'test-report-r1.md')).toContain('conflicts in: packages/a.ts');
    expect(b.exec.calls.filter((call) => call.command === 'node')).toHaveLength(0);
  });

  it('[ADRR-17] a patch is applied in reverse after its run, so a second patched request finds the scratch clean and makes no second tree (valid)', async () => {
    const b = bed();
    await answer(b, [
      { kind: 'run-tests', specs: [SPEC], patch: PATCH },
      { kind: 'run-tests', specs: [SPEC], patch: PATCH },
    ]);
    const applied = b.git.calls.filter((call) => call.method === 'applyPatch');
    expect(applied.map((call) => call.args[2] === true)).toStrictEqual([false, true, false, true]);
    expect(adds(b)).toHaveLength(1);
    expect(text(b, 'test-report-r1.md')).toContain('with the patch of your request applied');
  });

  it('[ADRR-18] a reverse apply that fails changes nothing in the report, and a run with no patch adds no reverse call (exceptional, valid)', async () => {
    const b = bed();
    const failing = {
      ...b.git,
      applyPatch: (cwd: string, patch: string, reverse?: boolean) =>
        reverse === true
          ? op<{ errors: GitError }>('failing-reverse')(async (ctx) =>
              Promise.resolve(
                ctx.fail(new GitError({ message: 'reverse failed', args: [], stderr: 'x' })),
              ),
            )
          : b.git.applyPatch(cwd, patch),
    };
    const out = await answer({ ...b, context: { ...b.context, git: failing } }, [
      { kind: 'run-tests', specs: [SPEC], patch: PATCH },
    ]);
    expect(out.kind).toBe('follow-up');
    expect(text(b, 'test-report-r1.md')).toContain('with the patch of your request applied');
    const plain = bed();
    await answer(plain, [{ kind: 'run-tests', specs: [SPEC] }]);
    expect(plain.git.calls.filter((call) => call.method === 'applyPatch')).toHaveLength(0);
  });

  it('[ADRR-19] a scratch of the base merged with main that holds a change is not given again, so a second request gets a clean merge (exceptional)', async () => {
    const b = bed({ git: { status: [' M packages/a.ts'] } });
    const request: InputRequest = {
      kind: 'run-tests',
      specs: [SPEC],
      base: 'issue-branch-merged-with-main',
    };
    await answer(b, [request, request]);
    expect(b.git.calls.filter((call) => call.method === 'mergedCommit')).toHaveLength(2);
    expect(adds(b)).toHaveLength(2);
  });

  const GRAPH = `${TREE}/.nx/workspace-data/project-graph.json`;
  const graphOf = (names: readonly string[]): string =>
    JSON.stringify({
      nodes: Object.fromEntries(
        names.map((name) => [name, { data: { root: `packages/${name}` } }]),
      ),
    });

  it('[ADRR-20] a project that the saved graph names runs without the extra nx show projects call (valid)', async () => {
    const b = bed();
    b.files.texts.set(GRAPH, graphOf(['kernel', 'core']));
    await answer(b, [{ kind: 'run-target', target: 'lint', project: 'kernel' }]);
    expect(b.exec.calls.some((call) => call.args.includes('projects'))).toBe(false);
    expect(b.exec.calls.some((call) => call.args.includes('kernel:lint'))).toBe(true);
  });

  it('[ADRR-21] a project that the saved graph does not name is still checked with nx show projects and refused when it is not listed (invalid)', async () => {
    const b = bed({ stdout: { 'pnpm nx show projects': 'kernel\ncore\n' } });
    b.files.texts.set(GRAPH, graphOf(['kernel']));
    await answer(b, [{ kind: 'run-target', target: 'test', project: 'nope' }]);
    expect(text(b, 'target-runs/r1-1-nope-test.log')).toContain('Nx has no project nope');
    expect(b.exec.calls.some((call) => call.args.includes('projects'))).toBe(true);
  });

  it('[ADRR-22] a project that is new since the graph was saved is found by the listing and runs (exceptional)', async () => {
    const b = bed({ stdout: { 'pnpm nx show projects': '["kernel","fresh"]' } });
    b.files.texts.set(GRAPH, graphOf(['kernel']));
    await answer(b, [{ kind: 'run-target', target: 'test', project: 'fresh' }]);
    expect(b.exec.calls.some((call) => call.args.includes('fresh:test'))).toBe(true);
  });

  it('[ADRR-23] a graph file that is no JSON falls back to the listing (exceptional)', async () => {
    const b = bed({ stdout: { 'pnpm nx show projects': '["kernel"]' } });
    b.files.texts.set(GRAPH, 'not json');
    await answer(b, [{ kind: 'run-target', target: 'test', project: 'kernel' }]);
    expect(b.exec.calls.some((call) => call.args.includes('projects'))).toBe(true);
    expect(b.exec.calls.some((call) => call.args.includes('kernel:test'))).toBe(true);
  });
});
