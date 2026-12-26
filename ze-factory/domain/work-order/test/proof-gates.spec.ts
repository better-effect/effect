import { fakeClock, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { HOOK_FILE, MODULES_FILE } from '@better-effect/zf-worktrees';
import { ExecError, serialLock } from '@better-effect/zf-model';
import type { ResultRequest } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeTracker,
  sampleIssue,
  sampleOrder,
  sampleResult,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type { Exec } from '@better-effect/zf-ports';
import type { FakeGit, ScriptedExec } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';
import { answerRequests } from '../src/input-requests.ts';
import { PROOF_GATES, runProofGates } from '../src/proof-gates.ts';
import type { ProofVerdict } from '../src/proof-gates.ts';
import { planTreeOf } from '../src/plan-tree.ts';
import type { RequestContext, RequestRun } from '../src/request-kinds.ts';

const MAIN = 'c'.repeat(40);
const PATCH = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n';
const ASK: ResultRequest = {
  kind: 'run-target',
  project: 'kernel',
  target: 'test',
  base: 'origin/main',
  patch: PATCH,
};
const LINES = PROOF_GATES.map(([, command]) => command.join(' '));

interface Bed {
  readonly files: MemoryFolder;
  readonly git: FakeGit;
  readonly exec: ScriptedExec;
  readonly context: RequestContext;
  readonly order: RequestRun;
}

function bed(codes: Readonly<Record<string, readonly number[]>> = {}, stopAt = ''): Bed {
  const files = memoryFolder();
  const controller = stopper();
  const exec = scriptedExec(codes, {
    stdout: { 'pnpm nx show projects': 'kernel\n', [LINES[0] ?? '']: 'lint says no\n' },
    onCall: (input) => {
      const key = [input.command, ...input.args].join(' ');
      if (key.startsWith('pnpm install')) {
        files.texts.set(`${input.cwd ?? ''}/${MODULES_FILE}`, 'layout');
      }
      if (key === 'pnpm run prepare') files.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
      if (key === stopAt) controller.abort();
    },
  });
  const git = fakeGit({ head: MAIN, remote: { 'origin/main': MAIN, [MAIN]: MAIN } });
  const context: RequestContext = {
    tracker: fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: 12, labels: ['stage:plan'], title: 'the item' })],
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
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
    roomPrepareStages: [],
  };
  const order: RequestRun = {
    order: sampleOrder({
      state: 'plan',
      runDir: SAMPLE_RUN_DIR,
      issue: { number: 12, title: 'the item', url: 'https://example.test/12' },
      pull: null,
      worktree: null,
    }),
    rounds: 0,
    pickPosted: true,
    claimed: sampleClaimed({ state: 'plan', issue: 12 }),
  };
  return { files, git, exec, context, order };
}

async function proven(b: Bed): Promise<void> {
  valueOf(await run(answerRequests(b.context, b.order, [ASK])));
  const result = sampleResult({ outcome: 'needs-input', effects: [], requests: [ASK] });
  b.files.texts.set(`${SAMPLE_RUN_DIR}/result-1.json`, JSON.stringify(result));
}

async function verdictOf(b: Bed): Promise<ProofVerdict> {
  return valueOf(await run(runProofGates(b.context, b.order, 7)));
}

const ranGates = (b: Bed): readonly string[] =>
  b.exec.calls
    .map((call) => [call.command, ...call.args].join(' '))
    .filter((key) => LINES.includes(key));

describe('unit tests generated from this BDD description: Given a plan run that sent a patch with a request, When the director runs the proof gates, Then lint, vocabulary, docs and API report run on the patch and each failure is a finding', () => {
  it('[PRG-01] the four gates run on the last patch that ran, and the patch is taken out again (valid)', async () => {
    const b = bed();
    await proven(b);
    expect(await verdictOf(b)).toStrictEqual({
      kind: 'passed',
      gates: ['lint', 'vocabulary', 'docs', 'api-report'],
    });
    expect(ranGates(b)).toStrictEqual(LINES);
    const patches = b.git.calls.filter((call) => call.method === 'applyPatch').slice(-2);
    expect(patches.map((call) => [call.args[1], call.args[2] === true])).toStrictEqual([
      [PATCH, false],
      [PATCH, true],
    ]);
  });

  it('[PRG-02] each gate that fails is a finding with its output and its log, and the others still run (invalid)', async () => {
    const b = bed({ [LINES[0] ?? '']: [1], [LINES[3] ?? '']: [1] });
    await proven(b);
    const verdict = await verdictOf(b);
    expect(verdict).toMatchObject({ kind: 'refused', check: 'lint, api-report' });
    const [lint] = verdict.kind === 'refused' ? verdict.findings : [];
    expect(lint?.what).toContain('lint says no');
    expect(lint?.logs).toStrictEqual(['logs/proof-lint.log']);
    expect(b.files.texts.get(`${SAMPLE_RUN_DIR}/logs/proof-lint.log`)).toContain('lint says no');
    expect(ranGates(b)).toStrictEqual(LINES);
  });

  it('[PRG-03] a run with no patch runs no gate (valid)', async () => {
    const b = bed();
    expect(await verdictOf(b)).toStrictEqual({ kind: 'no-patch' });
    expect(b.exec.calls).toHaveLength(0);
  });

  it('[PRG-04] a stop between two gates ends the check as stopped (exceptional)', async () => {
    const b = bed({}, LINES[1] ?? '');
    await proven(b);
    expect(await verdictOf(b)).toStrictEqual({ kind: 'stopped' });
    expect(ranGates(b)).toStrictEqual(LINES.slice(0, 2));
  });
  it('[PRG-05] a gate over its time is a finding with its name and the limit, and another failure to start is a fault (exceptional)', async () => {
    for (const reason of ['timeout', 'not-installed'] as const) {
      const b = bed();
      await proven(b);
      const limits: number[] = [];
      const exec: Exec = (input) => {
        if ([input.command, ...input.args].join(' ') !== LINES[0]) return b.exec(input);
        limits.push(input.timeout);
        return op<{ errors: ExecError }>('gate-fails')(async (ctx) =>
          Promise.resolve(ctx.fail(new ExecError({ message: 'gone', command: [], reason }))),
        );
      };
      const verdict = await verdictOf({ ...b, context: { ...b.context, exec } });
      expect(limits).toStrictEqual([420_000]);
      if (reason === 'timeout') {
        expect(verdict).toMatchObject({ kind: 'refused', check: 'lint' });
        const [finding] = verdict.kind === 'refused' ? verdict.findings : [];
        expect(finding?.what).toContain('ran longer than 7 minutes');
        expect(ranGates(b)).toStrictEqual(LINES.slice(1));
      } else {
        expect(verdict).toStrictEqual({ kind: 'fault', why: 'lint: gone' });
      }
    }
  });

  it('[PTR-01] the tree of a plan is a worktree of the run at the base commit, made once and not in the main clone (valid)', async () => {
    const b = bed();
    const treeOf = async () => valueOf(await run(planTreeOf(b.context, b.order, MAIN)));
    const first = await treeOf();
    expect(first).toMatchObject({ kind: 'tree' });
    const path = first.kind === 'tree' ? first.path : '';
    expect(path).toContain('/main/.worktrees/');
    expect(valueOf(await run(b.git.head(path)))).toBe(MAIN);
    expect(b.exec.calls).toHaveLength(0);
    expect(await treeOf()).toStrictEqual(first);
    await proven(b);
    expect(b.exec.calls.some((call) => call.args[0] === 'install')).toBe(true);
  });

  it('[PTR-02] a base commit that cannot be read gives no tree (invalid)', async () => {
    const b = bed();
    const gone = await run(planTreeOf(b.context, b.order, 'e'.repeat(40)));
    expect(valueOf(gone)).toMatchObject({ kind: 'failed' });
  });
});
