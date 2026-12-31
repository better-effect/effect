import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { ok, run } from '@better-effect/kernel';
import { contribute } from '../src/cli.ts';
import { TEST_PRICES } from './support/prices.ts';
import { NO_SPANS } from './support/start-rig.ts';
import type { ContributeDeps, ContributeEnd } from '../src/cli-types.ts';
import { HARNESSES } from '../src/harnesses.ts';
import { runPlan } from '../src/contribute-run.ts';
import type { GoEnd } from '../src/contribute-run.ts';
import type { LoopDeps } from '@better-effect/zf-director';
import { stepsOf } from '@better-effect/zf-director';
import { GO_PROMPT } from '../src/summary.ts';
import { candidateRig, redIssue } from '@better-effect/zf-claims/testkit';
import { herdrHost } from '@better-effect/zf-session-host-herdr';
import { world } from './support/check-world.ts';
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
import { JOBS } from '@better-effect/zf-registry';

const CONFIG_FILE = '/cfg/agent-director.json';
const CONFIG = sampleConfig();
const REPLIES = ['', 'mbp', '1', '1', '', 'n'];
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

async function dryMain(
  args: readonly string[],
  replies: readonly string[],
  head?: string,
  hand = true,
) {
  const w = world({ coreDouble: true, ...(head === undefined ? {} : { head }) });
  const prompter = fakePrompter(replies);
  const files = fakeFiles({ texts: TEXTS, pid: FAKE_PID });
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
    spans: NO_SPANS,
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
    jobPlugins: JOBS,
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
});
