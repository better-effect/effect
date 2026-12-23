import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { ok, run } from '@better-effect/kernel';
import { contribute } from '../src/cli.ts';
import { TEST_PRICES } from './support/prices.ts';
import type { ContributeDeps, ContributeEnd } from '../src/cli.ts';
import { HARNESSES } from '../src/harnesses.ts';
import { runPlan } from '../src/contribute-run.ts';
import type { GoEnd } from '../src/contribute-run.ts';
import type { LoopDeps } from '@better-effect/zf-director';
import { stepsOf } from '@better-effect/zf-director';
import { GO_PROMPT } from '../src/summary.ts';
import { candidateRig, redIssue } from '@better-effect/zf-claims/testkit';
import { herdrHost } from '@better-effect/zf-session-host-herdr';
import { world } from './support/check-world.ts';
import { CheckFailed } from '@better-effect/zf-model';
import {
  fakeFiles,
  FAKE_PID,
  fakePrompter,
  fakeExec,
  fakeLog,
  fakeSignals,
  sampleConfig,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
  realTables,
} from '@better-effect/zf-testkit';
import { memoryAttempts } from '@better-effect/zf-effects/testkit';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import { fakeTelemetry } from '@better-effect/zf-director/testkit';
import { memoryLanes } from '@better-effect/zf-heavy-queue';

const CONFIG_FILE = '/cfg/agent-director.json';
const CONFIG = sampleConfig();
const REPLIES = ['', 'mbp', '1', '1', 'n'];
const STUB_DRY = ['--config', CONFIG_FILE, '--hc', 'node stub.ts', '--dry-run'];
const CORE_WRITES = ['open', 'label', 'send', 'keys'] as const;
const TRACKER_WRITES = [
  'createRef',
  'deleteRef',
  'postComment',
  'editComment',
  'deleteComment',
  'assign',
  'swapLabel',
  'addLabel',
  'removeLabel',
  'editIssueBody',
  'openPull',
  'markReady',
  'editPullBody',
  'postReview',
  'setVerdictStatus',
  'fileIssue',
  'addSubIssue',
  'addDependency',
  'removeDependency',
  'closeIssue',
  'queuePull',
  'enqueuePull',
  'updateBranch',
  'rerunVerdict',
  'rerunFailedJobs',
  'dismissReview',
] as const;
const GIT_WRITES = [
  'standOn',
  'addWorktree',
  'markWorktree',
  'removeWorktree',
  'merge',
  'pushSha',
] as const;

const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [CONFIG_FILE]: JSON.stringify(CONFIG),
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.repositoryFile}`]: `- \`R\`: \`${SAMPLE_REPOSITORY}\`.`,
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]:
    '- `wip-plan`: 15. The WIP limit.\n- `wip-code`: 10. The WIP limit.\n',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});

const RULES = [
  { match: ['claude', '--version'], output: { stdout: '2.1.352 (Claude Code)\n' } },
  {
    match: ['claude', 'auth', 'status', '--json'],
    output: {
      stdout: JSON.stringify({
        loggedIn: true,
        authMethod: 'claude.ai',
        apiProvider: 'firstParty',
      }),
    },
  },
  { match: ['bash', 'telemetry.sh', '--check'], output: { stdout: 'OK   logs\n' } },
];

function rigOf(replies: readonly string[], head?: string, saved?: string) {
  const w = world({ coreDouble: true, ...(head === undefined ? {} : { head }) });
  const prompter = fakePrompter(replies);
  const files = fakeFiles({
    texts: TEXTS,
    pid: FAKE_PID,
    ...(saved === undefined ? {} : { answer: saved }),
  });
  const exec = fakeExec([...RULES]);
  const deps: ContributeDeps = {
    env: {},
    cwd: SAMPLE_MAIN_CLONE,
    host: 'mbp.local',
    now: () => w.clock.now(),
    restart: 0,
    exec,
    prompter,
    files,
    mainCloneOf: () => async () => Promise.resolve(ok(SAMPLE_MAIN_CLONE)),
    userHome: '/home/octo',
    harnesses: HARNESSES,
    git: () => w.git,
    sessionHost: herdrHost,
    core: () => w.core,
    tracker: () => w.tracker,
    prices: TEST_PRICES,
    slotsOf: (answer) =>
      ok(
        answer.lines.flatMap((line, at) =>
          Array.from({ length: line.workers }, (_unused, n) => ({
            slot: `${answer.prefix}-${line.harness}-${String(at)}${String(n)}`,
          })),
        ),
      ),
  };
  return { w, prompter, files, exec, deps };
}

async function dryMain(
  args: readonly string[],
  replies: readonly string[],
  head?: string,
  hand = true,
  saved?: string,
) {
  const { w, prompter, files, exec, deps } = rigOf(replies, head, saved);
  const found = await run(contribute(args, deps), {}, { clock: w.clock });
  const end: ContributeEnd =
    found.kind === 'ok' ? found.value : unreachable(`contribute gave ${found.kind}`);
  if (end.kind !== 'go') return unreachable('expected go');
  const board = candidateRig({ issues: [redIssue(7)], numbers: [7] });
  const loop: LoopDeps = {
    clock: w.clock,
    exec,
    files,
    signals: fakeSignals(),
    log: fakeLog(),
    host: { pid: FAKE_PID, hostName: 'mbp', userHome: '/home/octo' },
    env: {},
    harnesses: fakeHarnesses({}),
    steps: stepsOf,
    tools: { otel: 'otel.ts', worker: 'worker.ts' },
    attempts: () => memoryAttempts(),
    lanes: memoryLanes,
    telemetry: fakeTelemetry().of,
    core: () => w.core,
    tracker: () => w.tracker,
    git: () => w.git,
    board: () => board.ports.source,
    token: () => async () => Promise.resolve(ok('tok')),
  };
  const ended = hand
    ? await run(runPlan(end satisfies GoEnd, loop), {}, { clock: w.clock })
    : undefined;
  return { w, prompter, files, ended, end };
}

function methodsOf(calls: readonly { readonly method: string }[]): readonly string[] {
  return calls.map((call) => call.method);
}

describe('dry-main: unit tests generated from this BDD description: Given the flow of contribute and the hand-off to the director that main.ts runs, When --dry-run is given with a board that has an item to take and a clone behind the base ref, Then no terminal, label, text, key, comment, ref, checkout or other write is called, and the same flow without --dry-run does reach the go prompt', () => {
  it('[ADDM-01] a dry run calls no write of herdr-core, of the tracker or of git from the flags to the end (valid)', async () => {
    const found = await dryMain(STUB_DRY, REPLIES, 'c'.repeat(40));
    const ended = found.ended;
    expect(ended?.kind).toBe('ok');
    const text = ended?.kind === 'ok' ? ended.value.lines.join('\n') : '';
    expect(text).toContain('would take #7');
    expect(ended?.kind === 'ok' ? ended.value.exit : 1).toBe(0);
    const core = methodsOf(found.w.core.calls);
    for (const name of CORE_WRITES) expect(core).not.toContain(name);
    const tracker = methodsOf(found.w.tracker.calls);
    for (const name of TRACKER_WRITES) expect(tracker).not.toContain(name);
    const git = methodsOf(found.w.git.calls);
    for (const name of GIT_WRITES) expect(git).not.toContain(name);
    expect(found.files.written).toStrictEqual([]);
  });

  it('[ADDM-02] a dry run never asks for go (valid)', async () => {
    const found = await dryMain(STUB_DRY, REPLIES);
    expect(found.prompter.said.join('\n')).not.toContain(GO_PROMPT);
    expect(found.prompter.asked).not.toContain(GO_PROMPT);
    expect(found.end.plan.flags.dryRun).toBe(true);
  });

  it('[ADDM-03] a run without --dry-run and the answer go does move the clone, so the proof above can fail (invalid)', async () => {
    const found = await dryMain(
      ['--config', CONFIG_FILE, '--hc', 'node stub.ts'],
      [...REPLIES, 'go'],
      'c'.repeat(40),
      false,
    );
    expect(methodsOf(found.w.git.calls)).toContain('standOn');
    expect(found.end.plan.flags.dryRun).toBe(false);
  });
  it('[ADDM-04] a saved answer of 21 workers with a staged Opus line and a staged Sonnet line is shown with its stages, and the dry run gives the red item to the first Sonnet slot that may take it (valid)', async () => {
    const answer = JSON.stringify({
      version: 1,
      login: 'octo',
      machine: 'mbp',
      prefix: 'mbp',
      lines: [
        {
          harness: 'claude',
          model: 'claude-opus-5-5',
          workers: 10,
          states: ['plan', 'plan-review', 'red-review', 'code-review'],
        },
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2, states: ['red', 'green'] },
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 9 },
      ],
      jobs: [],
      savedAt: '2026-12-18T10:00:00.000Z',
    });
    const found = await dryMain(STUB_DRY, [], 'c'.repeat(40), true, answer);
    const said = found.prompter.said.join('\n');
    expect(said).toContain(
      'claude  claude-opus-5-5  Anthropic  x10  stages: plan, plan-review, red-review, code-review',
    );
    expect(said).toContain('claude  claude-sonnet-5-5  Anthropic  x2  stages: red, green');
    expect(said).toContain('Workers: 21');
    expect(found.prompter.asked).toStrictEqual([]);
    const ended = found.ended;
    const lines = ended?.kind === 'ok' ? ended.value.lines : [];
    expect(lines.filter((line) => line.includes('has nothing to take'))).toHaveLength(20);
    expect(lines.filter((line) => line.includes('would take #7 (red)'))).toStrictEqual([
      'dry run: mbp-worker-11 would take #7 (red) item 7',
    ]);
    expect(found.files.written).toStrictEqual([]);
  });

  it('[ADDM-05] a saved answer with an unknown stage ends the start with a refusal that names the line and asks nothing (invalid)', async () => {
    const answer = JSON.stringify({
      version: 1,
      login: 'octo',
      machine: 'mbp',
      prefix: 'mbp',
      lines: [{ harness: 'claude', model: 'claude-opus-5-5', workers: 2, states: ['plan', 'x'] }],
      jobs: [],
      savedAt: '2026-12-18T10:00:00.000Z',
    });
    const { w, prompter, deps } = rigOf([], 'c'.repeat(40), answer);
    const found = await run(contribute(STUB_DRY, deps), {}, { clock: w.clock });
    expect(found.kind).toBe('failure');
    const error = found.kind === 'failure' ? found.error : undefined;
    expect(error instanceof CheckFailed ? error.message : '').toContain(
      'line 1 (claude claude-opus-5-5): states names x, which is not a stage',
    );
    expect(prompter.asked).toStrictEqual([]);
  });
});
