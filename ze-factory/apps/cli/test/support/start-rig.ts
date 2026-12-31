import { err, ok, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { ToolIoError } from '@better-effect/tools-io';
import { OtelReportError } from '@better-effect/tools-otel-report';
import { herdrHost } from '@better-effect/zf-session-host-herdr';
import {
  fakeExec,
  fakeFiles,
  fakePrompter,
  sampleConfig,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
} from '@better-effect/zf-testkit';
import type { ExecRule, FakeFiles, FakePrompter } from '@better-effect/zf-testkit';
import type { Command, GitExtras } from '@better-effect/zf-model';
import type { GitPort, TrackerPort } from '@better-effect/zf-ports';
import { contribute } from '../../src/cli.ts';
import type { ContributeDeps, ContributeEnd, PriceSource } from '../../src/cli-types.ts';
import { HARNESSES } from '../../src/harnesses.ts';
import { TEST_PRICES } from './prices.ts';
import { world } from './check-world.ts';
import type { World, WorldOverrides } from './check-world.ts';

export const HC_VARIABLE = herdrHost.variables.command;
export const CONFIG_FILE = '/cfg/agent-director.json';
export const CODEX_MODELS = JSON.stringify({
  models: [{ slug: 'gpt-6-luna', visibility: 'list' }],
});
export const HARNESS_RULES: readonly ExecRule[] = [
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
export const REPLIES = ['', 'mbp', '1', '1', '', 'n', '1', '1', ''];
export const WITH_CONFIG = ['--config', CONFIG_FILE];
export const STUB_RUN = [...WITH_CONFIG, '--hc', 'node stub.ts'];

export const NO_SPANS: ContributeDeps['spans'] = Object.freeze({
  send: () => async () =>
    Promise.resolve(err(new OtelReportError({ message: 'this test sends no span' }))),
  save: () => err(new ToolIoError({ message: 'this test saves no span' })),
});

export interface Started {
  readonly result: Result<ContributeEnd, unknown>;
  readonly prompter: FakePrompter;
  readonly files: FakeFiles;
  readonly w: World;
  readonly commands: readonly Command[];
  readonly repositories: readonly string[];
  readonly trusted: readonly (readonly string[])[];
  readonly extras: readonly (GitExtras | undefined)[];
}

export const USER_HOME = '/home/octo';

export function textsOf(
  extra: Readonly<Record<string, string>> = {},
): Readonly<Record<string, string>> {
  return {
    [CONFIG_FILE]: JSON.stringify(sampleConfig()),
    [`${SAMPLE_MAIN_CLONE}/${sampleConfig().repositoryFile}`]: `- \`R\`: \`${SAMPLE_REPOSITORY}\`.`,
    ...extra,
  };
}

export function filesOf(extra: Readonly<Record<string, string>> = {}): FakeFiles {
  return fakeFiles({ texts: textsOf(extra) });
}

export function cwdOf(over: { readonly cwd?: string }): string {
  return over.cwd ?? SAMPLE_MAIN_CLONE;
}

export function mainCloneFor(over: {
  readonly mainCloneOf?: ContributeDeps['mainCloneOf'];
}): ContributeDeps['mainCloneOf'] {
  return over.mainCloneOf ?? (() => async () => Promise.resolve(ok(SAMPLE_MAIN_CLONE)));
}

export function gateOf(over: {
  readonly gatePrograms?: ContributeDeps['gatePrograms'];
}): Pick<ContributeDeps, 'gatePrograms'> | Record<string, never> {
  return over.gatePrograms === undefined ? {} : { gatePrograms: over.gatePrograms };
}

function readerOf(over: {
  readonly defaultBranch?: ContributeDeps['defaultBranch'];
  readonly useLogin?: ContributeDeps['useLogin'];
  readonly checkApp?: ContributeDeps['checkApp'];
}): Pick<ContributeDeps, 'checkApp' | 'defaultBranch' | 'useLogin'> {
  return {
    ...(over.checkApp === undefined ? {} : { checkApp: over.checkApp }),
    ...(over.defaultBranch === undefined ? {} : { defaultBranch: over.defaultBranch }),
    ...(over.useLogin === undefined ? {} : { useLogin: over.useLogin }),
  };
}

function wakeOf(over: {
  readonly wake?: ContributeDeps['wake'];
}): Pick<ContributeDeps, 'wake'> | Record<string, never> {
  return over.wake === undefined ? {} : { wake: over.wake };
}

function settingsOf(settings: string | undefined): Readonly<Record<string, string>> {
  return settings === undefined ? {} : { [`${USER_HOME}/.claude/settings.json`]: settings };
}

function personOf(over: {
  readonly userHome?: string;
  readonly exec?: ContributeDeps['exec'];
  readonly spans?: ContributeDeps['spans'];
}): Pick<ContributeDeps, 'userHome' | 'exec' | 'spans'> {
  return {
    spans: over.spans ?? NO_SPANS,
    userHome: over.userHome ?? USER_HOME,
    exec: over.exec ?? fakeExec([...HARNESS_RULES]),
  };
}

export async function started(
  args: readonly string[],
  replies: readonly string[],
  over: {
    readonly world?: WorldOverrides;
    readonly files?: FakeFiles;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly settings?: string;
    readonly git?: (base: World['git']) => GitPort;
    readonly tracker?: (base: World['tracker']) => TrackerPort;
    readonly prices?: PriceSource;
    readonly gatePrograms?: ContributeDeps['gatePrograms'];
    readonly cwd?: string;
    readonly mainCloneOf?: ContributeDeps['mainCloneOf'];
    readonly restart?: number;
    readonly userHome?: string;
    readonly exec?: ContributeDeps['exec'];
    readonly wake?: ContributeDeps['wake'];
    readonly defaultBranch?: ContributeDeps['defaultBranch'];
    readonly useLogin?: ContributeDeps['useLogin'];
    readonly checkApp?: ContributeDeps['checkApp'];
    readonly spans?: ContributeDeps['spans'];
  } = {},
): Promise<Started> {
  const asked = args.includes('--hc') || (over.env?.[HC_VARIABLE] ?? '') !== '';
  const w = world({ ...(asked ? { coreDouble: true } : {}), ...over.world });
  const prompter = fakePrompter(replies);
  const files = over.files ?? filesOf(settingsOf(over.settings));
  const commands: Command[] = [];
  const repositories: string[] = [];
  const trusted: (readonly string[])[] = [];
  const extras: (GitExtras | undefined)[] = [];
  const deps: ContributeDeps = {
    env: over.env ?? {},
    cwd: cwdOf(over),
    host: 'mbp.local',
    now: () => w.clock.now(),
    restart: over.restart ?? 0,
    ...personOf(over),
    ...wakeOf(over),
    prompter,
    files,
    mainCloneOf: mainCloneFor(over),
    harnesses: HARNESSES,
    git: (_clone, _repository, given) => {
      extras.push(given);
      return over.git?.(w.git) ?? w.git;
    },
    ...readerOf(over),
    sessionHost: herdrHost,
    core: (command) => {
      commands.push(command);
      return w.core;
    },
    tracker: (repository, logins) => {
      repositories.push(repository);
      trusted.push(logins);
      return over.tracker?.(w.tracker) ?? w.tracker;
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
  return { result, prompter, files, w, commands, repositories, trusted, extras };
}
