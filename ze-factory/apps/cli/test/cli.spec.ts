import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { contribute, parseFlags, USAGE } from '../src/cli.ts';
import { herdrHost } from '@better-effect/zf-session-host-herdr';
import { mainCloneOf } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import { pricesChecked, TEST_PRICES } from './support/prices.ts';
import type { ContributeDeps, ContributeEnd, PriceSource } from '../src/cli.ts';
import { HARNESSES } from '../src/harnesses.ts';
import { decodeConfig } from '../src/cli-config.ts';
import {
  CheckFailed,
  Declined,
  DirectorRunning,
  GitError,
  UsageError,
  DEFAULT_BASE_REF,
  valueOp,
} from '@better-effect/zf-model';
import { GO_PROMPT } from '../src/summary.ts';
import type { Command } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { world } from './support/check-world.ts';
import type { World, WorldOverrides } from './support/check-world.ts';
import {
  fakeFiles,
  FAKE_PID,
  fakePrompter,
  fakeExec,
  PROMPT_END,
  sampleConfig,
  sampleFlags,
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
} from '@better-effect/zf-testkit';
import type { FakeFiles, FakePrompter, ExecRule } from '@better-effect/zf-testkit';

const HC_VARIABLE = herdrHost.variables.command;
const CONFIG_FILE = '/cfg/agent-director.json';
const CODEX_MODELS = JSON.stringify({
  models: [
    { slug: 'gpt-6-luna', visibility: 'list' },
    { slug: 'gpt-6-sol', visibility: 'list' },
  ],
});
const HARNESS_RULES: readonly ExecRule[] = [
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
  { match: ['codex', '--version'], output: { stdout: 'codex-cli 0.178.0\n' } },
  { match: ['codex', 'login', 'status'], output: { stderr: 'Logged in using ChatGPT\n' } },
  { match: ['codex', 'debug', 'models'], output: { stdout: CODEX_MODELS } },
  { match: ['bash', 'telemetry.sh', '--check'], output: { stdout: 'OK   logs\n' } },
];
const REPLIES = ['', 'mbp', '1', '1', 'n', '1', '1'];
const WITH_CONFIG = ['--config', CONFIG_FILE];
const STUB_RUN = [...WITH_CONFIG, '--hc', 'node stub.ts'];

interface Started {
  readonly result: Result<ContributeEnd, unknown>;
  readonly prompter: FakePrompter;
  readonly files: FakeFiles;
  readonly w: World;
  readonly commands: readonly Command[];
  readonly repositories: readonly string[];
}

const USER_HOME = '/home/octo';

function textsOf(extra: Readonly<Record<string, string>> = {}): Readonly<Record<string, string>> {
  return {
    [CONFIG_FILE]: JSON.stringify(sampleConfig()),
    [`${SAMPLE_MAIN_CLONE}/${sampleConfig().repositoryFile}`]: `- \`R\`: \`${SAMPLE_REPOSITORY}\`.`,
    ...extra,
  };
}

function filesOf(extra: Readonly<Record<string, string>> = {}): FakeFiles {
  return fakeFiles({ texts: textsOf(extra) });
}

function cwdOf(over: { readonly cwd?: string }): string {
  return over.cwd ?? SAMPLE_MAIN_CLONE;
}

function mainCloneFor(over: {
  readonly mainCloneOf?: ContributeDeps['mainCloneOf'];
}): ContributeDeps['mainCloneOf'] {
  return over.mainCloneOf ?? (() => async () => Promise.resolve(ok(SAMPLE_MAIN_CLONE)));
}

function gateOf(over: {
  readonly gatePrograms?: ContributeDeps['gatePrograms'];
}): Pick<ContributeDeps, 'gatePrograms'> | Record<string, never> {
  return over.gatePrograms === undefined ? {} : { gatePrograms: over.gatePrograms };
}

async function started(
  args: readonly string[],
  replies: readonly string[],
  over: {
    readonly world?: WorldOverrides;
    readonly files?: FakeFiles;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly settings?: string;
    readonly git?: (base: World['git']) => GitPort;
    readonly prices?: PriceSource;
    readonly gatePrograms?: ContributeDeps['gatePrograms'];
    readonly cwd?: string;
    readonly mainCloneOf?: ContributeDeps['mainCloneOf'];
  } = {},
): Promise<Started> {
  const asked = args.includes('--hc') || (over.env?.[HC_VARIABLE] ?? '') !== '';
  const w = world({ ...(asked ? { coreDouble: true } : {}), ...over.world });
  const prompter = fakePrompter(replies);
  const files =
    over.files ??
    filesOf(
      over.settings === undefined ? {} : { [`${USER_HOME}/.claude/settings.json`]: over.settings },
    );
  const commands: Command[] = [];
  const repositories: string[] = [];
  const deps: ContributeDeps = {
    env: over.env ?? {},
    cwd: cwdOf(over),
    host: 'mbp.local',
    now: () => w.clock.now(),
    exec: fakeExec([...HARNESS_RULES]),
    prompter,
    files,
    mainCloneOf: mainCloneFor(over),
    userHome: USER_HOME,
    harnesses: HARNESSES,
    git: () => over.git?.(w.git) ?? w.git,
    sessionHost: herdrHost,
    core: (command) => {
      commands.push(command);
      return w.core;
    },
    tracker: (repository) => {
      repositories.push(repository);
      return w.tracker;
    },
    prices: over.prices ?? TEST_PRICES,
    ...gateOf(over),
    slotsOf: (answer) =>
      ok(
        answer.lines.flatMap((line, at) =>
          Array.from({ length: line.workers }, (_unused, n) => ({
            slot: `${answer.prefix}-${line.harness}-${String(at)}${String(n)}`,
          })),
        ),
      ),
  };
  const result = await run(contribute(args, deps), {}, { clock: w.clock });
  return { result, prompter, files, w, commands, repositories };
}

async function finished<A>(operation: Op<A, unknown>): Promise<A> {
  const result = await run(operation);
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function endOf(found: Started): ContributeEnd {
  return found.result.kind === 'ok'
    ? found.result.value
    : unreachable(`expected an end, got ${found.result.kind}`);
}

function errorOf(found: Started): unknown {
  return found.result.kind === 'failure' ? found.result.error : unreachable('expected a failure');
}

function flagsOf(args: readonly string[]): ReturnType<typeof parseFlags> {
  return parseFlags(args);
}

describe('cli: unit tests generated from this BDD description: Given the flags and the ports of a machine, When pnpm contribute parses the flags and runs the flow up to go, Then each wrong flag is a usage error, the checks and the questions come in order, a config that names a harness that is not registered stops the flow before any port is used, the heavy queue section of the config defaults to width 1 and 10 minutes and refuses a width that is no whole number from 1 to 8, and nothing is written before go', () => {
  it('[AD-CLI-01] every flag parses into Flags; --stop gives drain and --stop now gives now (valid)', () => {
    expect(flagsOf([])).toStrictEqual({ kind: 'ok', value: sampleFlags() });
    expect(
      flagsOf([
        '--setup',
        '--dry-run',
        '--once',
        '--any-reviewer',
        '--first',
        '12,13',
        '--only',
        '12,13,14',
        '--jobs',
        'sweep,heal',
        '--hc',
        'node stub.ts',
        '--base-ref',
        'origin/issue-3562',
        '--config',
        'x.json',
        '--max-items',
        '3',
        '--max-items-per-slot',
        '2',
        '--max-minutes',
        '90',
        '--max-prs',
        '0',
      ]),
    ).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({
        setup: true,
        dryRun: true,
        once: true,
        anyReviewer: true,
        first: [12, 13],
        only: [12, 13, 14],
        jobs: ['sweep', 'heal'],
        hostCommand: ['node', 'stub.ts'],
        baseRef: 'origin/issue-3562',
        config: 'x.json',
        maxItems: 3,
        maxItemsPerSlot: 2,
        maxMinutes: 90,
        maxPrs: 0,
      }),
    });
    expect(flagsOf(['--stop'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ stop: 'drain' }),
    });
    expect(flagsOf(['--stop', 'now'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ stop: 'now' }),
    });
    expect(flagsOf(['--status'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ status: true }),
    });
    expect(flagsOf(['--check-core'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ checkCore: true }),
    });
    expect(flagsOf(['-h'])).toStrictEqual({ kind: 'ok', value: sampleFlags({ help: true }) });
    expect(DEFAULT_BASE_REF).toBe('origin/main');
  });

  it('[AD-CLI-02] an unknown flag, --herdr, --check-herdr, --hc, --jobs or --first with no value, and --first 12,x are usage errors (invalid)', () => {
    for (const args of [
      ['--nope'],
      ['--herdr', 'node stub.ts'],
      ['--check-herdr'],
      ['--hc'],
      ['--jobs'],
      ['--first'],
      ['--first', '12,x'],
      ['--hc='],
      ['now'],
      ['--stop', 'now', 'again'],
    ]) {
      const result = flagsOf(args);
      expect(result.kind).toBe('failure');
      if (result.kind === 'failure') expect(result.error).toBeInstanceOf(UsageError);
    }
  });

  it('[AD-CLI-44] a mode flag refuses each flag of a run with a message that names both, and --config, --hc and --since with --report stay allowed (invalid, valid)', () => {
    const refused: readonly (readonly [readonly string[], string])[] = [
      [['--stop', '--once'], '--stop takes no run flag: --once'],
      [['--status', '--dry-run'], '--status takes no run flag: --dry-run'],
      [['--report', '--setup'], '--report takes no run flag: --setup'],
      [['--check-core', '--any-reviewer'], '--check-core takes no run flag: --any-reviewer'],
      [['--stop', '--allow-unpriced'], '--stop takes no run flag: --allow-unpriced'],
      [['--status', '--first', '12'], '--status takes no run flag: --first'],
      [['--status', '--only', '12'], '--status takes no run flag: --only'],
      [['--status', '--states', 'red'], '--status takes no run flag: --states'],
      [['--status', '--jobs', 'sweep'], '--status takes no run flag: --jobs'],
      [['--status', '--space', 'a'], '--status takes no run flag: --space'],
      [['--status', '--base-ref', 'dev'], '--status takes no run flag: --base-ref'],
      [['--status', '--max-items', '2'], '--status takes no run flag: --max-items'],
      [
        ['--status', '--max-items-per-slot', '2'],
        '--status takes no run flag: --max-items-per-slot',
      ],
      [['--status', '--max-minutes', '2'], '--status takes no run flag: --max-minutes'],
      [['--status', '--max-prs', '0'], '--status takes no run flag: --max-prs'],
    ];
    for (const [args, message] of refused) {
      const result = flagsOf(args);
      if (result.kind !== 'failure') return unreachable(`${message}: expected a failure`);
      expect(result.error).toBeInstanceOf(UsageError);
      expect(result.error.message).toBe(message);
    }
    for (const args of [
      ['--stop', '--config', 'a.json'],
      ['--check-core', '--hc', 'node stub.ts'],
      ['--report', '--since', '6'],
      ['--status', '--base-ref', DEFAULT_BASE_REF],
    ]) {
      expect(flagsOf(args).kind).toBe('ok');
    }
  });

  it('[AD-CLI-45] --first with an item that --only does not list is refused, and a listed item is valid (invalid, valid)', () => {
    const outside = flagsOf(['--only', '12,13', '--first', '14']);
    if (outside.kind !== 'failure') return unreachable('expected a failure');
    expect(outside.error.message).toBe('--first 14 is not in --only');
    expect(flagsOf(['--only', '12,13', '--first', '13']).kind).toBe('ok');
    expect(flagsOf(['--first', '14']).kind).toBe('ok');
  });

  it('[AD-CLI-03] --max-items 0, --only x and --max-prs -1 are usage errors; --max-prs 0 is valid (invalid)', () => {
    const zero = flagsOf(['--max-items', '0']);
    if (zero.kind !== 'failure') return unreachable('expected a failure');
    expect(zero.error.message).toBe('--max-items needs a whole number of 1 or more');
    expect(flagsOf(['--only', 'x']).kind).toBe('failure');
    const negative = flagsOf(['--max-prs=-1']);
    if (negative.kind !== 'failure') return unreachable('expected a failure');
    expect(negative.error.message).toBe('--max-prs needs a whole number of 0 or more');
    expect(flagsOf(['--max-prs', '0']).kind).toBe('ok');
    expect(flagsOf(['--max-minutes', '1.5']).kind).toBe('failure');
    return undefined;
  });

  it('[AD-CLI-04] --stop later, --jobs clean, --base-ref -x and --status with --stop are usage errors (invalid)', () => {
    for (const args of [
      ['--stop', 'later'],
      ['--jobs', 'clean'],
      ['--jobs', 'sweep,sweep'],
      ['--base-ref=-x'],
      ['--base-ref', 'a b'],
    ]) {
      expect(flagsOf(args).kind).toBe('failure');
    }
    const both = flagsOf(['--status', '--stop']);
    if (both.kind !== 'failure') return unreachable('expected a failure');
    expect(both.error.message).toBe(
      'choose one of --help, --stop, --status, --check-core, --report',
    );
    expect(flagsOf(['--help', '--status']).kind).toBe('failure');
    return undefined;
  });

  it('[AD-CLI-05] herdr-core and two harnesses found, two lines chosen, go: the end is go with the answer and the summary was printed (valid)', async () => {
    const found = await started([...WITH_CONFIG, '--hc', 'node stub.ts'], [...REPLIES, 'go']);
    const end = endOf(found);
    if (end.kind !== 'go') return unreachable('expected go');
    expect(end.plan.login).toBe('octo');
    expect(end.plan.repository).toBe('better-effect/effect');
    expect(end.plan.core).toStrictEqual(['node', 'stub.ts']);
    expect(end.plan.mainClone).toBe(SAMPLE_MAIN_CLONE);
    expect(end.plan.answer.lines.map((line) => line.model)).toStrictEqual([
      'claude-opus-5-5',
      'gpt-6-luna',
    ]);
    expect(end.plan.vendorPolicy.vendorOf('claude-sonnet-5-5')).toBe('Anthropic');
    expect(end.plan.report.telemetry).toBe(true);
    expect(end.harnesses.map((harness) => harness.id)).toStrictEqual([
      'claude',
      'codex',
      'opencode',
      'grok',
    ]);
    expect(found.prompter.said).toContain('OK   gh login: octo');
    expect(found.prompter.said).toContain('Login: octo  Machine: mbp-local  Prefix: mbp');
    expect(found.prompter.said).toContain('This run writes to better-effect/effect as octo.');
    expect(found.prompter.asked.at(-1)).toBe(GO_PROMPT);
    expect(found.commands).toStrictEqual([['node', 'stub.ts']]);
    expect(found.repositories).toStrictEqual(['better-effect/effect']);
    expect(found.w.tracker.calls.map((call) => call.method)).toStrictEqual(['login', 'canWrite']);
    return undefined;
  });

  it('[AD-CLI-06] --help prints the usage and takes no lock and reads no config (valid)', async () => {
    const found = await started(['--help'], []);
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 0 });
    expect(found.prompter.said).toStrictEqual([USAGE]);
    expect(found.w.core.calls).toStrictEqual([]);
    expect(found.w.tracker.calls).toStrictEqual([]);
    expect(found.prompter.asked).toStrictEqual([]);
    expect(await run(found.files.state.holder())).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[AD-CLI-07] --stop with no running agent-director writes no stop file; with one, it writes drain (valid)', async () => {
    const none = await started(['--stop'], []);
    expect(endOf(none)).toStrictEqual({ kind: 'done', code: 0 });
    expect(none.prompter.said).toStrictEqual([
      `contribute: no agent-director runs with the home ${USER_HOME}/.better-effect/agent-director. Nothing to stop.`,
    ]);
    expect(await run(none.files.stop.read())).toStrictEqual({ kind: 'ok', value: undefined });
    const running = fakeFiles({ lockPid: 777 });
    const drain = await started(['--stop'], [], { files: running });
    expect(drain.prompter.said).toStrictEqual(['contribute: asked agent-director 777 to drain.']);
    expect(await run(running.stop.read())).toStrictEqual({ kind: 'ok', value: 'drain flag\n' });
    const now = await started(['--stop', 'now'], [], { files: running });
    expect(now.prompter.said).toStrictEqual(['contribute: asked agent-director 777 to stop now.']);
    expect(await run(running.stop.read())).toStrictEqual({ kind: 'ok', value: 'now flag\n' });
  });

  it('[AD-CLI-08] the lock names a live process: DirectorRunning and no check ran (exceptional)', async () => {
    const found = await started(WITH_CONFIG, [], {
      files: fakeFiles({
        lockPid: 777,
        texts: { [CONFIG_FILE]: JSON.stringify(sampleConfig()) },
      }),
    });
    const error = errorOf(found);
    expect(error).toBeInstanceOf(DirectorRunning);
    if (error instanceof DirectorRunning) expect(error.pid).toBe(777);
    expect(found.w.core.calls).toStrictEqual([]);
    expect(found.w.tracker.calls).toStrictEqual([]);
  });

  it('[AD-CLI-42] --stop with no runner names the home folder, also a home that AGENT_DIRECTOR_HOME sets (invalid)', async () => {
    const other = await started(['--stop'], [], { env: { AGENT_DIRECTOR_HOME: '/srv/ad-home' } });
    expect(other.prompter.said).toStrictEqual([
      'contribute: no agent-director runs with the home /srv/ad-home. Nothing to stop.',
    ]);
  });

  it('[AD-CLI-43] a second runner is refused with the home folder, its pid and the lock file to remove when no runner runs (exceptional)', async () => {
    const found = await started(WITH_CONFIG, [], {
      files: fakeFiles({
        lockPid: 777,
        texts: { [CONFIG_FILE]: JSON.stringify(sampleConfig()) },
      }),
    });
    expect(errorOf(found)).toMatchObject({
      message: `an agent-director already runs with the home ${USER_HOME}/.better-effect/agent-director (pid 777). When no runner runs, remove ${USER_HOME}/.better-effect/agent-director/director.lock.`,
      pid: 777,
    });
  });

  it('[AD-CLI-09] two starts against one fake store: the first locks, the second fails with DirectorRunning (exceptional)', async () => {
    const files = filesOf();
    const first = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
    expect(endOf(first).kind).toBe('go');
    const second = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
    const error = errorOf(second);
    expect(error).toBeInstanceOf(DirectorRunning);
    if (error instanceof DirectorRunning) expect(error.pid).toBe(FAKE_PID);
  });

  it('[AD-CLI-39] the lock removes a stop file of an earlier runner, so the new start works and is not stopped at once (exceptional)', async () => {
    const files = fakeFiles({
      stop: 'now flag\n',
      texts: {
        [CONFIG_FILE]: JSON.stringify(sampleConfig()),
        [`${SAMPLE_MAIN_CLONE}/${sampleConfig().repositoryFile}`]: `- \`R\`: \`${SAMPLE_REPOSITORY}\`.`,
      },
    });
    const first = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
    expect(endOf(first).kind).toBe('go');
    expect(await run(files.stop.read())).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[AD-CLI-39B] a start that finds a live runner leaves the stop file alone, because that file is for the live runner (invalid)', async () => {
    const files = fakeFiles({
      lockPid: 777,
      stop: 'drain flag\n',
      texts: { [CONFIG_FILE]: JSON.stringify(sampleConfig()) },
    });
    const found = await started(WITH_CONFIG, [], { files });
    expect(errorOf(found)).toBeInstanceOf(DirectorRunning);
    expect(await run(files.stop.read())).toStrictEqual({ kind: 'ok', value: 'drain flag\n' });
  });

  it('[AD-CLI-40] a state file of another main clone that holds a run refuses the start, and the message names the clone, the file and the fix (invalid)', async () => {
    const other = sampleState({
      repository: SAMPLE_REPOSITORY,
      mainClone: '/work/other',
      slots: [sampleSlot({ run: sampleRun(), phase: 'running' })],
    });
    const files = fakeFiles({ state: other, texts: textsOf() });
    const found = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
    const error = errorOf(found);
    expect(error).toBeInstanceOf(CheckFailed);
    expect(error).toMatchObject({
      check: 'state',
      message: `the state file ${USER_HOME}/.better-effect/agent-director/state.json belongs to the main clone /work/other of ${SAMPLE_REPOSITORY}`,
      fix: 'start in that clone, remove the file once no runner of that clone runs, or set AGENT_DIRECTOR_HOME to another folder',
    });
  });

  it('[AD-CLI-41] a state file of the same clone, one of another clone with no run and no used session, or no state file, lets the start go (valid)', async () => {
    const empty = sampleState({
      mainClone: '/work/other',
      slots: [sampleSlot({ run: null, phase: 'free' })],
    });
    const same = sampleState({
      mainClone: SAMPLE_MAIN_CLONE,
      slots: [sampleSlot({ run: sampleRun() })],
    });
    for (const state of [empty, same, undefined]) {
      const files = fakeFiles({
        ...(state === undefined ? {} : { state }),
        texts: textsOf(),
      });
      const found = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
      expect(endOf(found).kind).toBe('go');
    }
  });

  it('[AD-CLI-41B] a state file of another clone with a used session refuses the start too (invalid)', async () => {
    const used = sampleState({
      mainClone: '/work/other',
      slots: [
        sampleSlot({
          run: null,
          phase: 'free',
          session: { state: 'used', clearedAt: null, startedIn: null, lastTryAt: null },
        }),
      ],
    });
    const files = fakeFiles({ state: used, texts: textsOf() });
    const found = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
    expect(errorOf(found)).toBeInstanceOf(CheckFailed);
  });

  it('[AD-CLI-10] hc missing: CheckFailed with the install fix, and the fake herdr-core and tracker recorded no write (invalid)', async () => {
    const w = world();
    w.core.failNext('version', 'not-installed');
    const prompter = fakePrompter([]);
    const files = filesOf();
    const result = await run(
      contribute(WITH_CONFIG, {
        env: {},
        cwd: SAMPLE_MAIN_CLONE,
        host: 'mbp',
        now: () => 0,
        exec: fakeExec([...HARNESS_RULES]),
        prompter,
        files,
        mainCloneOf: () => async () => Promise.resolve(ok(SAMPLE_MAIN_CLONE)),
        userHome: USER_HOME,
        harnesses: HARNESSES,
        git: () => w.git,
        sessionHost: herdrHost,
        core: () => w.core,
        tracker: () => w.tracker,
        prices: TEST_PRICES,
        slotsOf: () => ok([]),
      }),
      {},
      { clock: w.clock },
    );
    if (result.kind !== 'failure') return unreachable('expected a failure');
    expect(result.error).toBeInstanceOf(CheckFailed);
    if (result.error instanceof CheckFailed) {
      expect(result.error.message).toBe('herdr-core installed: hc is not installed');
      expect(result.error.fix).toBe('install herdr-core (the hc command)');
    }
    expect(prompter.said).toContain(
      'FAIL herdr-core installed: hc is not installed. Fix: install herdr-core (the hc command)',
    );
    expect(prompter.asked).toStrictEqual([]);
    expect(w.core.calls.map((call) => call.method)).toStrictEqual(['version']);
    expect(w.tracker.calls.map((call) => call.method)).toStrictEqual(['login', 'canWrite']);
    expect(files.written).toStrictEqual([]);
    return undefined;
  });

  it('[AD-CLI-11] --dry-run returns go without asking go (valid)', async () => {
    const found = await started([...WITH_CONFIG, '--dry-run'], REPLIES);
    expect(endOf(found).kind).toBe('go');
    expect(found.prompter.asked).not.toContain(GO_PROMPT);
    expect(found.prompter.said).toContain(
      'Dry run: nothing is written to the tracker and no session starts.',
    );
    expect(found.w.core.calls).toStrictEqual([]);
  });

  it('[AD-CLI-12] --check-core prints each gap and ends with 1, or with 0 and no gap (valid, invalid)', async () => {
    const clean = await started([...WITH_CONFIG, '--check-core'], []);
    expect(endOf(clean)).toStrictEqual({ kind: 'done', code: 0 });
    expect(clean.prompter.said).toStrictEqual([
      'herdr-core contract: every method and field is there',
    ]);
    const gaps = await started([...WITH_CONFIG, '--check-core'], [], {
      world: { contract: { methods: [], generation: 1, doc: {} } },
    });
    expect(endOf(gaps)).toStrictEqual({ kind: 'done', code: 1 });
    expect(gaps.prompter.said[0]).toBe('herdr-core contract: missing method hello');
    expect(gaps.prompter.said).toContain('herdr-core contract: missing field labels');
    expect(await run(gaps.files.state.holder())).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[AD-CLI-13] no --config is a usage error that names pnpm contribute (exceptional)', async () => {
    const found = await started([], []);
    const error = errorOf(found);
    expect(error).toBeInstanceOf(UsageError);
    if (error instanceof UsageError)
      expect(error.message).toBe('--config is missing: run pnpm contribute');
    const missing = await started(['--config', '/nope.json'], []);
    expect(errorOf(missing)).toBeInstanceOf(UsageError);
    const bad = await started(WITH_CONFIG, [], {
      files: fakeFiles({
        texts: { [CONFIG_FILE]: JSON.stringify({ ...sampleConfig(), repositoryFile: '' }) },
      }),
    });
    const badError = errorOf(bad);
    expect(badError).toBeInstanceOf(UsageError);
    if (badError instanceof UsageError) {
      expect(badError.message).toBe('the config file has no valid repositoryFile');
    }
  });

  it('[AD-CLI-14] decodeConfig accepts the sample config and refuses a text that is no object (valid, invalid)', () => {
    expect(decodeConfig(JSON.stringify(sampleConfig()))).toStrictEqual({
      kind: 'ok',
      value: sampleConfig(),
    });
    expect(decodeConfig('[]').kind).toBe('failure');
    expect(decodeConfig('nope').kind).toBe('failure');
    const partial = decodeConfig(JSON.stringify({ ...sampleConfig(), transitionFiles: [1] }));
    expect(partial.kind === 'failure' ? partial.error.message : '').toBe(
      'the config file has no valid transitionFiles',
    );
  });

  it('[AD-CLI-14C] decodeConfig keeps the list of built files that a prepared room must hold, and refuses one that is missing, empty or not a list of texts (valid, invalid, exceptional)', () => {
    const kept = decodeConfig(JSON.stringify({ ...sampleConfig(), builtFiles: ['a/dist/x.js'] }));
    expect(kept.kind === 'ok' ? kept.value.builtFiles : undefined).toStrictEqual(['a/dist/x.js']);
    for (const bad of [[], [1], 'a', null]) {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), builtFiles: bad }));
      expect(found.kind === 'failure' ? found.error.message : 'ok').toBe(
        'the config file has no valid builtFiles',
      );
    }
    const without = Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => key !== 'builtFiles'),
    );
    const missing = decodeConfig(JSON.stringify(without));
    expect(missing.kind === 'failure' ? missing.error.message : 'ok').toBe(
      'the config file has no valid builtFiles',
    );
  });

  it('[AD-CLI-14B] decodeConfig keeps the number of the question queue, and refuses one that is no positive whole number or is missing (valid, invalid)', () => {
    const queue = decodeConfig(JSON.stringify({ ...sampleConfig(), questionQueue: 731 }));
    expect(queue.kind === 'ok' ? queue.value.questionQueue : undefined).toBe(731);
    for (const bad of [0, -3, 1.5, '730', null, true]) {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), questionQueue: bad }));
      expect(found.kind === 'failure' ? found.error.message : 'ok').toBe(
        'the config file has no valid questionQueue',
      );
    }
    const without = Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => key !== 'questionQueue'),
    );
    const missing = decodeConfig(JSON.stringify(without));
    expect(missing.kind === 'failure' ? missing.error.message : 'ok').toBe(
      'the config file has no valid questionQueue',
    );
  });

  it('[AD-CLI-24] decodeConfig keeps the harnesses subset in the order of the file and leaves the key out when the file has none (valid)', () => {
    const none = decodeConfig(JSON.stringify(sampleConfig()));
    expect(none.kind === 'ok' ? Object.hasOwn(none.value, 'harnesses') : undefined).toBe(false);
    const some = decodeConfig(
      JSON.stringify({ ...sampleConfig(), harnesses: ['codex', 'claude'] }),
    );
    expect(some).toStrictEqual({
      kind: 'ok',
      value: { ...sampleConfig(), harnesses: ['codex', 'claude'] },
    });
  });

  it('[AD-CLI-25] decodeConfig refuses a harnesses value that is empty, not a list, not slugs or has a repeated id (invalid)', () => {
    for (const bad of [[], 'claude', [1], ['Not A Slug'], ['claude', 'claude'], null]) {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), harnesses: bad }));
      expect(found.kind === 'failure' ? found.error.message : 'ok').toBe(
        'the config file has no valid harnesses',
      );
    }
  });

  it('[AD-CLI-26] a config that names a harness that is not registered ends with the usage error before any check, question or port is used (exceptional)', async () => {
    const files = filesOf({
      [CONFIG_FILE]: JSON.stringify({ ...sampleConfig(), harnesses: ['codex', 'pi'] }),
    });
    const found = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
    const error = errorOf(found);
    expect(error).toBeInstanceOf(UsageError);
    expect(error instanceof UsageError ? error.message : '').toBe(
      'harnesses names pi, which is not registered',
    );
    expect(found.prompter.said).toStrictEqual([]);
    expect(found.prompter.asked).toStrictEqual([]);
    expect(found.commands).toStrictEqual([]);
    expect(found.repositories).toStrictEqual([]);
    expect(found.w.git.calls).toStrictEqual([]);
    expect(files.written).toStrictEqual([]);
  });

  it('[AD-CLI-27] a config that names one registered harness runs the checks for that harness only (valid)', async () => {
    const files = filesOf({
      [CONFIG_FILE]: JSON.stringify({ ...sampleConfig(), harnesses: ['codex'] }),
    });
    const found = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
    const text = found.prompter.said.join('\n');
    expect(text).toContain('codex');
    expect(text).not.toContain('claude');
  });

  it('[AD-CLI-28] decodeConfig keeps the heavy queue section of the file, and gives width 1, short width 1, the long gates preflight and 10 minutes when a key or the section is missing (valid)', () => {
    const without = Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => key !== 'heavyQueue'),
    );
    const none = decodeConfig(JSON.stringify(without));
    expect(none.kind === 'ok' ? none.value.heavyQueue : undefined).toStrictEqual({
      width: 1,
      shortWidth: 1,
      longGates: ['preflight'],
      slowWaitMinutes: 10,
    });
    const wide = decodeConfig(
      JSON.stringify({
        ...sampleConfig(),
        heavyQueue: {
          width: 8,
          shortWidth: 4,
          longGates: ['preflight', 'clean-room'],
          slowWaitMinutes: 3,
        },
      }),
    );
    expect(wide.kind === 'ok' ? wide.value.heavyQueue : undefined).toStrictEqual({
      width: 8,
      shortWidth: 4,
      longGates: ['preflight', 'clean-room'],
      slowWaitMinutes: 3,
    });
    const half = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue: { width: 2 } }));
    expect(half.kind === 'ok' ? half.value.heavyQueue : undefined).toStrictEqual({
      width: 2,
      shortWidth: 1,
      longGates: ['preflight'],
      slowWaitMinutes: 10,
    });
    const none2 = decodeConfig(
      JSON.stringify({ ...sampleConfig(), heavyQueue: { longGates: [] } }),
    );
    expect(none2.kind === 'ok' ? none2.value.heavyQueue.longGates : undefined).toStrictEqual([]);
  });

  it('[AD-CLI-29] decodeConfig refuses a heavy queue width and short width that is no whole number from 1 to 8, a long gates list that is no list of non-empty names, a slow wait that is no positive whole number, and a section that is no object (invalid)', () => {
    const message = (heavyQueue: unknown): string => {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
      return found.kind === 'failure' ? found.error.message : 'ok';
    };
    for (const bad of [0, 9, 1.5, -1, '2', null, true]) {
      expect(message({ width: bad })).toBe('the config file has no valid heavyQueue.width');
    }
    for (const bad of [0, 9, 1.5, -1, '2', null, true]) {
      expect(message({ shortWidth: bad })).toBe(
        'the config file has no valid heavyQueue.shortWidth',
      );
    }
    for (const bad of [[''], [1], 'preflight', null, {}, ['preflight', null]]) {
      expect(message({ longGates: bad })).toBe('the config file has no valid heavyQueue.longGates');
    }
    expect(message({ width: 0, shortWidth: 0, longGates: 'x' })).toBe(
      'the config file has no valid heavyQueue.width, heavyQueue.shortWidth, heavyQueue.longGates',
    );
    for (const bad of [0, 2.5, '10', null]) {
      expect(message({ slowWaitMinutes: bad })).toBe(
        'the config file has no valid heavyQueue.slowWaitMinutes',
      );
    }
    expect(message({ width: 0, slowWaitMinutes: 0 })).toBe(
      'the config file has no valid heavyQueue.width, heavyQueue.slowWaitMinutes',
    );
    expect(message('wide')).toBe('the config file has no valid heavyQueue');
    expect(message(null)).toBe('the config file has no valid heavyQueue');
  });

  it('[AD-CLI-30] decodeConfig gives healMainClone false when the key is missing and keeps true or false when it is set (valid)', () => {
    const without = Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => key !== 'healMainClone'),
    );
    const none = decodeConfig(JSON.stringify(without));
    expect(none.kind === 'ok' ? none.value.healMainClone : undefined).toBe(false);
    const on = decodeConfig(JSON.stringify({ ...sampleConfig(), healMainClone: true }));
    expect(on.kind === 'ok' ? on.value.healMainClone : undefined).toBe(true);
    const off = decodeConfig(JSON.stringify({ ...sampleConfig(), healMainClone: false }));
    expect(off.kind === 'ok' ? off.value.healMainClone : undefined).toBe(false);
  });

  it('[AD-CLI-31] decodeConfig refuses a healMainClone that is no boolean (invalid)', () => {
    for (const bad of ['yes', 1, 0, null, [], {}]) {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), healMainClone: bad }));
      expect(found.kind === 'failure' ? found.error.message : 'ok').toBe(
        'the config file has no valid healMainClone',
      );
    }
  });

  it('[AD-CLI-32] decodeConfig gives sandboxWorkOrders false when the key is missing and keeps true or false when it is set (valid)', () => {
    const without = Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => key !== 'sandboxWorkOrders'),
    );
    const none = decodeConfig(JSON.stringify(without));
    expect(none.kind === 'ok' ? none.value.sandboxWorkOrders : undefined).toBe(false);
    const on = decodeConfig(JSON.stringify({ ...sampleConfig(), sandboxWorkOrders: true }));
    expect(on.kind === 'ok' ? on.value.sandboxWorkOrders : undefined).toBe(true);
    const off = decodeConfig(JSON.stringify({ ...sampleConfig(), sandboxWorkOrders: false }));
    expect(off.kind === 'ok' ? off.value.sandboxWorkOrders : undefined).toBe(false);
  });

  it('[AD-CLI-33] decodeConfig refuses a sandboxWorkOrders that is no boolean with a UsageError (invalid)', () => {
    for (const bad of ['yes', 'true', 1, 0, null, [], {}]) {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), sandboxWorkOrders: bad }));
      expect(found.kind === 'failure' ? found.error.message : 'ok').toBe(
        'the config file has no valid sandboxWorkOrders',
      );
      if (found.kind === 'failure') expect(found.error).toBeInstanceOf(UsageError);
    }
  });

  it('[AD-CLI-15] a start outside a repository is a CheckFailed that names the clone (exceptional)', async () => {
    const w = world();
    const prompter = fakePrompter([]);
    const result = await run(
      contribute(WITH_CONFIG, {
        env: {},
        cwd: '/tmp',
        host: 'mbp',
        now: () => 0,
        exec: fakeExec([]),
        prompter,
        files: filesOf(),
        userHome: USER_HOME,
        harnesses: HARNESSES,
        mainCloneOf: () => async () =>
          Promise.resolve({
            kind: 'failure',
            error: new GitError({ message: 'not a repository', args: [], stderr: '' }),
          }),
        git: () => w.git,
        sessionHost: herdrHost,
        core: () => w.core,
        tracker: () => w.tracker,
        prices: TEST_PRICES,
        slotsOf: () => ok([]),
      }),
      {},
      { clock: w.clock },
    );
    if (result.kind !== 'failure') return unreachable('expected a failure');
    expect(result.error).toBeInstanceOf(CheckFailed);
    if (result.error instanceof CheckFailed)
      expect(result.error.message).toBe('not inside the repository');
    return undefined;
  });

  it('[AD-CLI-20] --jobs sweep asks the job, saves it, prints its line and the warning, and the plan keeps the flag (valid)', async () => {
    const found = await started(
      [...WITH_CONFIG, '--hc', 'node stub.ts', '--jobs', 'sweep'],
      [...REPLIES, 'claude', '1', 'go'],
    );
    const end = endOf(found);
    if (end.kind !== 'go') return unreachable('expected go');
    expect(end.plan.flags.jobs).toStrictEqual(['sweep']);
    expect(end.plan.answer.jobs.map((line) => line.job)).toStrictEqual(['sweep']);
    expect(found.prompter.asked).toContain('Harness for the sweep job (claude, codex):');
    expect(found.prompter.said.some((line) => line.startsWith('Job sweep  claude'))).toBe(true);
    expect(found.prompter.said.some((line) => line.startsWith('WARN a job session keeps gh'))).toBe(
      true,
    );
    expect(found.prompter.said.some((line) => line.startsWith('Lease sweep'))).toBe(false);
    return undefined;
  });

  it('[AD-CLI-21] a dry run with --jobs sweep reads the lease of the log and prints that the lease is free (valid)', async () => {
    const found = await started(
      [...WITH_CONFIG, '--hc', 'node stub.ts', '--dry-run', '--jobs', 'sweep'],
      [...REPLIES, 'claude', '1'],
      { world: { sweepLog: 900 } },
    );
    expect(endOf(found).kind).toBe('go');
    expect(found.prompter.said).toContain('Lease sweep: free; this machine takes it after go.');
    return undefined;
  });

  it('[AD-CLI-22] no --jobs and no saved job lines: nothing about jobs is asked or printed (valid)', async () => {
    const found = await started([...WITH_CONFIG, '--hc', 'node stub.ts'], [...REPLIES, 'go']);
    expect(found.prompter.said.some((line) => line.startsWith('Job '))).toBe(false);
    expect(found.prompter.asked.some((line) => line.includes('job'))).toBe(false);
    return undefined;
  });

  it('[AD-CLI-16] the clone moves to the base ref only after go, once, and never in a dry run or after no (valid, invalid)', async () => {
    const behind = { head: 'c'.repeat(40) };
    const moved = await started(STUB_RUN, [...REPLIES, 'go'], { world: behind });
    expect(endOf(moved).kind).toBe('go');
    expect(moved.w.git.calls.filter((call) => call.method === 'standOn')).toHaveLength(1);
    const declined = await started(STUB_RUN, [...REPLIES, 'no'], { world: behind });
    expect(errorOf(declined)).toBeInstanceOf(Declined);
    expect(declined.w.git.calls.map((call) => call.method)).not.toContain('standOn');
    const dry = await started([...STUB_RUN, '--dry-run'], REPLIES, { world: behind });
    expect(endOf(dry).kind).toBe('go');
    expect(dry.w.git.calls.map((call) => call.method)).not.toContain('standOn');
    const level = await started(STUB_RUN, [...REPLIES, 'go']);
    expect(level.w.git.calls.map((call) => call.method)).not.toContain('standOn');
  });

  it('[AD-CLI-17] a clone that became dirty after the checks is not moved at go and the person is told (exceptional)', async () => {
    let reads = 0;
    const found = await started(STUB_RUN, [...REPLIES, 'go'], {
      world: { head: 'c'.repeat(40) },
      git: (base) => ({
        ...base,
        status: (clone) => {
          reads += 1;
          return reads === 1 ? base.status(clone) : valueOp(['M src/a.ts']);
        },
      }),
    });
    expect(endOf(found).kind).toBe('go');
    expect(found.w.git.calls.map((call) => call.method)).not.toContain('standOn');
    expect(found.prompter.said).toContain(
      'The main clone has changed files, so it does not move to the base ref.',
    );
  });

  it('[AD-CLI-18] the usage says that --once is one run for each slot (valid)', () => {
    expect(USAGE).toContain('--once                       stop after one run for each slot');
    expect(USAGE).not.toContain('after one finished run');
  });

  it('[AD-CLI-51] the usage says that --max-prs opens no new pull request after n, and its exit line names the invalid state file and the third signal (valid)', () => {
    expect(USAGE).toContain(
      '--max-prs <n>                open no new pull request after n (0 or more)',
    );
    expect(USAGE).not.toContain('stop after n pull requests');
    expect(USAGE).toContain(
      'Exit codes: 0 done, 1 a check failed, 2 usage, 3 not confirmed, 4 fault (also an invalid state file before go), 5 already running, 130 a third signal while it stops now.',
    );
  });

  it('[AD-CLI-19] the plan marks the herdr-core double only when the command was given and herdr-core answers as the stub (valid, invalid)', async () => {
    const real = await started([...WITH_CONFIG, '--hc', 'node core.js'], [...REPLIES, 'go'], {
      world: { coreVersion: '1.4.0' },
    });
    const kept = endOf(real);
    expect(kept.kind === 'go' ? kept.plan.coreDouble : undefined).toBe(false);
    expect(
      real.prompter.said.some((line) => line.includes('claude reports its status to herdr-core')),
    ).toBe(true);
    const stub = await started([...WITH_CONFIG, '--hc', 'node stub.ts'], [...REPLIES, 'go']);
    const double = endOf(stub);
    expect(double.kind === 'go' ? double.plan.coreDouble : undefined).toBe(true);
    const named = await started(WITH_CONFIG, [...REPLIES, 'go'], {
      env: { [HC_VARIABLE]: 'node stub.ts' },
    });
    const viaEnv = endOf(named);
    expect(viaEnv.kind === 'go' ? viaEnv.plan.coreDouble : undefined).toBe(true);
    const unasked = await started(WITH_CONFIG, [...REPLIES, 'go'], {
      world: { coreDouble: true },
    });
    const stayed = endOf(unasked);
    expect(stayed.kind === 'go' ? stayed.plan.coreDouble : undefined).toBe(false);
  });

  it('[AD-CLI-23] the settings of Claude Code reach the harness check: an apiKeyHelper leaves Claude out (invalid)', async () => {
    const found = await started([...WITH_CONFIG, '--dry-run'], REPLIES, {
      settings: JSON.stringify({ apiKeyHelper: 'echo key' }),
    });
    expect(found.prompter.said.some((line) => line.includes('claude login is api-key'))).toBe(true);
  });

  it('[AD-HRC-80] the command of herdr-core is hc by default, the words of --hc when given, the words of AGENT_DIRECTOR_HC when only the variable is set, and --hc wins over the variable (valid)', async () => {
    const plain = await started([...WITH_CONFIG, '--check-core'], []);
    expect(plain.commands).toStrictEqual([['hc']]);
    const flag = await started([...WITH_CONFIG, '--check-core', '--hc', 'node stub.ts --x'], []);
    expect(flag.commands).toStrictEqual([['node', 'stub.ts', '--x']]);
    const named = await started([...WITH_CONFIG, '--check-core'], [], {
      env: { [HC_VARIABLE]: 'hc connect --session s1' },
    });
    expect(named.commands).toStrictEqual([['hc', 'connect', '--session', 's1']]);
    const both = await started([...WITH_CONFIG, '--check-core', '--hc', 'node stub.ts'], [], {
      env: { [HC_VARIABLE]: 'hc' },
    });
    expect(both.commands).toStrictEqual([['node', 'stub.ts']]);
    const blank = await started([...WITH_CONFIG, '--check-core'], [], {
      env: { [HC_VARIABLE]: '   ' },
    });
    expect(blank.commands).toStrictEqual([['hc']]);
  });

  it('[AD-HRC-81] --check-core with a herdr-core that fails the contract call prints the failure and ends with 1 (invalid)', async () => {
    const w = world();
    w.core.failNext('gaps', 'no-answer');
    const prompter = fakePrompter([]);
    const files = filesOf();
    const result = await run(
      contribute([...WITH_CONFIG, '--check-core'], {
        env: {},
        cwd: SAMPLE_MAIN_CLONE,
        host: 'mbp',
        now: () => 0,
        exec: fakeExec([...HARNESS_RULES]),
        prompter,
        files,
        mainCloneOf: () => async () => Promise.resolve(ok(SAMPLE_MAIN_CLONE)),
        userHome: USER_HOME,
        harnesses: HARNESSES,
        git: () => w.git,
        sessionHost: herdrHost,
        core: () => w.core,
        tracker: () => w.tracker,
        prices: TEST_PRICES,
        slotsOf: () => ok([]),
      }),
      {},
      { clock: w.clock },
    );
    expect(result).toStrictEqual({ kind: 'ok', value: { kind: 'done', code: 1 } });
    expect(prompter.said).toStrictEqual(['herdr-core contract: fake gaps failed: no-answer']);
    expect(files.written).toStrictEqual([]);
  });
  it('[AD-CLI-34] --report and --report --since 6 parse into Flags with the hours (valid)', () => {
    expect(flagsOf(['--report'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ report: true }),
    });
    expect(flagsOf(['--report', '--since', '6'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ report: true, sinceHours: 6 }),
    });
    expect(USAGE).toContain('--report [--since <hours>]');
  });

  it('[AD-CLI-35] --since with no --report, with 0, with a word or over 366 days, and --report with another mode are usage errors (invalid)', () => {
    const alone = flagsOf(['--since', '6']);
    if (alone.kind !== 'failure') return unreachable('expected a failure');
    expect(alone.error.message).toBe('--since needs --report');
    const zero = flagsOf(['--report', '--since', '0']);
    if (zero.kind !== 'failure') return unreachable('expected a failure');
    expect(zero.error.message).toBe('--since needs a whole number of 1 or more');
    expect(flagsOf(['--report', '--since', 'x']).kind).toBe('failure');
    expect(flagsOf(['--report', '--since', '1e9']).kind).toBe('failure');
    const limit = String(24 * 366);
    expect(flagsOf(['--report', '--since', limit])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ report: true, sinceHours: 24 * 366 }),
    });
    for (const huge of [String(24 * 366 + 1), '99999999999999999999']) {
      const over = flagsOf(['--report', '--since', huge]);
      if (over.kind !== 'failure') return unreachable('expected a failure');
      expect(over.error.message).toBe(
        '--since needs a whole number of hours from 1 to 8784 (366 days)',
      );
    }
    expect(flagsOf(['--report', '--since']).kind).toBe('failure');
    expect(flagsOf(['--report', '--stop']).kind).toBe('failure');
    expect(flagsOf(['--report', '--help']).kind).toBe('failure');
    return undefined;
  });

  it('[AD-CLI-36] --report prints the report from the event log and the run folders, and starts nothing, claims nothing and takes no lock (valid)', async () => {
    const home = `${USER_HOME}/.better-effect/agent-director`;
    const runName = 'octo/mbp/w1@20261218T093000Z';
    const folder = `${SAMPLE_MAIN_CLONE}/.git/${sampleConfig().scratchFolder}/${runName}`;
    const ended = JSON.stringify({
      at: '2026-12-18T09:55:00.000Z',
      slot: 'w1',
      runId: runName,
      event: 'run-ended',
      detail: {
        outcome: 'handed-off',
        cause: null,
        state: 'red',
        tokens: 500,
        harness: 'grok',
        model: 'm',
      },
    });
    const files = filesOf({ [`${home}/events.jsonl`]: `${ended}\n` });
    await finished(files.runs.write(folder, 'work-order.md', '# order'));
    await finished(
      files.runs.write(
        folder,
        'work-order-2.md',
        '#\n\nYou asked for: issue 4. The agent-director did it:',
      ),
    );
    const found = await started([...WITH_CONFIG, '--report'], [], { files });
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 0 });
    const text = found.prompter.said.join('\n');
    expect(text).toContain('Report of the agent-director:');
    expect(text).toMatch(/^red +1 +0 +0 +0 +0 +0 +1$/mu);
    expect(text).toContain('input request: 1');
    expect(text).toContain('tokens known for 1 of 1 orders');
    expect(text).toContain('unreadable: 0');
    expect(found.commands).toStrictEqual([]);
    expect(found.repositories).toStrictEqual([]);
    expect(found.files.written).toStrictEqual([]);
    expect(await finished(files.state.holder())).toBeUndefined();
  });

  it('[AD-CLI-46] --report reads the rotated event files from the oldest to the newest and the current one last, so a rotation loses no run of the window (valid)', async () => {
    const home = `${USER_HOME}/.better-effect/agent-director`;
    const endedAt = (runName: string, at: string): string =>
      JSON.stringify({
        at,
        slot: 'w1',
        runId: runName,
        event: 'run-ended',
        detail: {
          outcome: 'handed-off',
          cause: null,
          state: 'red',
          tokens: 500,
          harness: 'grok',
          model: 'm',
        },
      });
    const files = filesOf({
      [`${home}/events.2.jsonl`]: `${endedAt('octo/mbp/w1@20261218T080000Z', '2026-12-18T08:30:00.000Z')}\n`,
      [`${home}/events.1.jsonl`]: `${endedAt('octo/mbp/w1@20261218T090000Z', '2026-12-18T09:30:00.000Z')}\n`,
      [`${home}/events.jsonl`]: `${endedAt('octo/mbp/w1@20261218T093000Z', '2026-12-18T09:55:00.000Z')}\n`,
    });
    const found = await started([...WITH_CONFIG, '--report'], [], { files });
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 0 });
    expect(found.prompter.said.join('\n')).toMatch(/^red +3 +0 +0 +0 +0 +0 +3$/mu);
  });

  it('[AD-CLI-47] --status says that no runner runs when the state file is from an earlier start, and says nothing of it when a runner holds the lock or no state file exists (valid)', async () => {
    const state = sampleState();
    const dead = await started(['--status'], [], { files: fakeFiles({ state }) });
    expect(dead.prompter.said[0]).toBe(
      `contribute: no agent-director runs with the home ${USER_HOME}/.better-effect/agent-director. The state below is from the start at ${state.startedAt}.`,
    );
    expect(dead.prompter.said.length).toBeGreaterThan(1);
    const live = await started(['--status'], [], { files: fakeFiles({ state, lockPid: 777 }) });
    expect(live.prompter.said.join('\n')).not.toContain('no agent-director runs');
    const none = await started(['--status'], []);
    expect(none.prompter.said.join('\n')).not.toContain('no agent-director runs');
  });

  it('[AD-CLI-48] a start from a linked worktree plans on the main clone that real git names (valid)', async () => {
    const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-cli-wt-')));
    try {
      const gitEnv = {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.test',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.test',
      };
      const git = (cwd: string, ...args: string[]): void => {
        execFileSync('git', args, { cwd, env: gitEnv, stdio: 'ignore' });
      };
      const main = path.join(temp, 'main');
      const linked = path.join(temp, 'linked');
      mkdirSync(main);
      git(main, 'init', '-q', '-b', 'main');
      writeFileSync(path.join(main, 'a.txt'), 'a');
      git(main, 'add', 'a.txt');
      git(main, 'commit', '-q', '-m', 'first');
      git(main, 'worktree', 'add', '-q', '--detach', linked);
      const found = await started([...STUB_RUN, '--dry-run'], REPLIES, {
        cwd: linked,
        mainCloneOf: (cwd) => mainCloneOf({ cwd, exec: execOf(gitEnv) }),
        files: filesOf({
          [`${main}/${sampleConfig().repositoryFile}`]: `- \`R\`: \`${SAMPLE_REPOSITORY}\`.`,
        }),
      });
      const end = endOf(found);
      expect(end.kind === 'go' ? end.plan.mainClone : '').toBe(main);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it('[AD-CLI-49] input that ends before go declines the start with no move and no further question (exceptional)', async () => {
    const files = filesOf();
    const behind = { head: 'c'.repeat(40) };
    const ended = await started(STUB_RUN, [...REPLIES, PROMPT_END], { files, world: behind });
    expect(errorOf(ended)).toBeInstanceOf(Declined);
    expect(ended.w.git.calls.map((call) => call.method)).not.toContain('standOn');
    expect(ended.prompter.asked.at(-1)).toBe(GO_PROMPT);
  });

  it('[AD-CLI-50] a dry run while a runner runs fails with DirectorRunning and its pid, and the lock of the runner stays (exceptional)', async () => {
    const files = fakeFiles({
      lockPid: 777,
      texts: { [CONFIG_FILE]: JSON.stringify(sampleConfig()) },
    });
    const found = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
    const error = errorOf(found);
    expect(error).toBeInstanceOf(DirectorRunning);
    if (error instanceof DirectorRunning) expect(error.pid).toBe(777);
    expect(found.prompter.asked).toStrictEqual([]);
    const again = await started([...WITH_CONFIG, '--dry-run'], REPLIES, { files });
    expect(errorOf(again)).toBeInstanceOf(DirectorRunning);
  });

  it('[AD-CLI-37] --report with no event log and no config still prints an empty report and says that there is no log (exceptional)', async () => {
    const found = await started(['--report', '--since', '3'], []);
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 0 });
    const text = found.prompter.said.join('\n');
    expect(text).toContain(
      `report: no event log at ${USER_HOME}/.better-effect/agent-director/events.jsonl`,
    );
    expect(text).toContain('orders: 0');
    expect(text).toContain('(3 h)');
    expect(text).toContain('unreadable: 0');
  });

  it('[AD-CLI-38] --allow-unpriced parses to allowUnpriced, a start with an unpriced slot ends with the refusal before any move, and the flag lets the start reach go with the plan date (valid, invalid)', async () => {
    expect(flagsOf(['--allow-unpriced'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ allowUnpriced: true }),
    });
    const bare: PriceSource = {
      file: '/p/prices.json',
      read: () => ok({ checked: '2026-12-21', models: {} }),
    };
    const behind = { head: 'c'.repeat(40) };
    const refused = await started(STUB_RUN, [...REPLIES, 'go'], { world: behind, prices: bare });
    expect(errorOf(refused)).toMatchObject({
      check: 'prices',
      message: 'prices: no API list price for claude-opus-5-5, gpt-6-luna in /p/prices.json',
    });
    expect(refused.w.git.calls.map((call) => call.method)).not.toContain('standOn');
    expect(refused.prompter.said.some((line) => line.startsWith('FAIL prices:'))).toBe(true);
    const allowed = await started([...STUB_RUN, '--allow-unpriced'], [...REPLIES, 'go'], {
      prices: bare,
    });
    const end = endOf(allowed);
    expect(end.kind === 'go' ? end.plan.pricesChecked : '').toBe('2026-12-21');
    expect(end.kind === 'go' ? end.plan.flags.allowUnpriced : false).toBe(true);
    expect(allowed.prompter.said.some((line) => line.startsWith('WARN prices:'))).toBe(true);
  });

  it('[AD-CLI-52] a start with a price table that is older than the limit says its age, and a table of the day says nothing (invalid, valid)', async () => {
    const old = pricesChecked('2024-01-01');
    const stale = await started(STUB_RUN, [...REPLIES, 'go'], { prices: old });
    expect(stale.prompter.said.some((line) => line.startsWith('WARN prices age:'))).toBe(true);
    const fresh = await started(STUB_RUN, [...REPLIES, 'go'], { prices: TEST_PRICES });
    expect(fresh.prompter.said.some((line) => line.startsWith('WARN prices age:'))).toBe(false);
  });

  it('[AD-CLI-53] a start where a gate command cannot start in the main clone ends with the refusal before any move and names the gate (invalid)', async () => {
    const none: ContributeDeps['gatePrograms'] = () => async () => Promise.resolve(ok(false));
    const refused = await started(STUB_RUN, [...REPLIES, 'go'], { gatePrograms: none });
    const error = errorOf(refused);
    expect(error).toMatchObject({ check: 'gate commands' });
    expect(error instanceof CheckFailed ? error.message : '').toContain('preflight: the program');
    expect(refused.w.git.calls.map((call) => call.method)).not.toContain('standOn');
    expect(refused.prompter.said.some((line) => line.startsWith('FAIL gate commands:'))).toBe(true);
  });
});
