import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { checked, constant, firstLine, lateLine, limitsOf, lineOf, within } from './check-line.ts';
import type { CheckLimit, CheckLine, Failing } from './check-line.ts';
import { CORE_CODES } from '@better-effect/zf-model';
import type { CoreError, DirectorConfig, Environment } from '@better-effect/zf-model';
import { harnessChecks } from './harness-checks.ts';
import type { UsableHarness } from './harness-checks.ts';
import { policyOf } from '@better-effect/zf-eligibility';
import type { ModelsPolicy } from '@better-effect/zf-eligibility';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { ConfigFinding, Exec, GitPort, IssueTrackerPort } from '@better-effect/zf-ports';
import type {
  HostGap,
  SessionHost,
  SessionHostProfile,
} from '@better-effect/zf-session-host-contract';
import { DEFAULT_SHELL, shellKindOf } from '@better-effect/zf-sessions';
import { telemetryStep } from './telemetry-check.ts';
import { gateStartLine } from './gate-start-line.ts';
import type { StartDeps } from '@better-effect/zf-gates';

export type { CheckID, CheckLevel, CheckLine } from './check-line.ts';
export type { UsableHarness } from './harness-checks.ts';

export const SHELL_FIX = 'start the runner from zsh, bash or fish';
export const BASE_REF_FIX = 'git fetch origin, or pass --base-ref with a ref that holds this file';
export const LOGIN_FIX = 'gh auth login';
export const ENV_FIX =
  'unset NX_WORKSPACE_ROOT_PATH, then start the director from a plain terminal and not from a tool that sets it';
export const DIRTY_LINES = 10;
export const SHA_LENGTH = 12;

export function isCoreDouble(version: string | undefined): boolean {
  return version?.endsWith('-stub') === true;
}

export interface CheckInput {
  readonly mainClone: string;
  readonly baseRef: string;
  readonly repository: string;
  readonly dryRun: boolean;
  readonly coreDouble: boolean;
  readonly config: DirectorConfig;
  readonly env: Environment;
  readonly restart?: boolean;
}
export interface CheckDeps {
  readonly core: SessionHost;
  readonly host: Pick<SessionHostProfile, 'displayName' | 'texts'>;
  readonly tracker: Pick<IssueTrackerPort, 'login' | 'canWrite'>;
  readonly git: GitPort;
  readonly exec: Exec;
  readonly harnesses: (listedIDs: readonly string[]) => readonly HarnessPlugin[];
  readonly gateStart?: StartDeps;
}
export interface MachineReport {
  readonly lines: readonly CheckLine[];
  readonly login: string | undefined;
  readonly coreVersion: string | undefined;
  readonly policy: ModelsPolicy | undefined;
  readonly usable: readonly UsableHarness[];
  readonly leftOut?: readonly string[];
  readonly telemetry: boolean;
  readonly telemetryEnabled?: string | undefined;
}

interface PolicyRead {
  readonly line: CheckLine;
  readonly policy: ModelsPolicy | undefined;
}

type HostWords = CheckDeps['host'];

function coreInstalled(core: SessionHost, host: HostWords, limit: CheckLimit): Op<CheckLine> {
  const name = `${host.displayName} installed`;
  const found = map(core.version(), (version) => lineOf('1', name, 'OK', version));
  const failed = orElse(found, (error: CoreError) =>
    constant(
      'core-missing',
      error.code === CORE_CODES.notInstalled
        ? lineOf('1', name, 'FAIL', host.texts.notInstalled, host.texts.installFix)
        : lineOf('1', name, 'FAIL', firstLine(error.message)),
    ),
  );
  return within(failed, lateLine('1', name, 'FAIL', limit), limit);
}

export function cleanEnvironmentLine(env: Environment): CheckLine {
  const name = 'clean environment';
  const root = env['NX_WORKSPACE_ROOT_PATH'];
  return root === undefined || root === ''
    ? lineOf('1b', name, 'OK', 'NX_WORKSPACE_ROOT_PATH is not set')
    : lineOf(
        '1b',
        name,
        'FAIL',
        'NX_WORKSPACE_ROOT_PATH is set, so every nx run of a worktree would build the clone it names',
        ENV_FIX,
      );
}

export function shellLine(env: Environment): CheckLine {
  const name = 'shell';
  const given = env['SHELL'];
  const shellPath = given === undefined || given === '' ? DEFAULT_SHELL : given;
  const kind = shellKindOf(shellPath);
  return kind === undefined
    ? lineOf(
        '1c',
        name,
        'FAIL',
        `$SHELL is ${shellPath}; the runner types posix or fish lines`,
        SHELL_FIX,
      )
    : lineOf('1c', name, 'OK', `${shellPath.split('/').pop() ?? shellPath} (${kind})`);
}

function coreAnswers(core: SessionHost, host: HostWords, limit: CheckLimit): Op<CheckLine> {
  const name = `${host.displayName} answers`;
  return checked(
    '2',
    name,
    map(core.answers(), (runs) =>
      runs
        ? lineOf('2', name, 'OK', 'yes')
        : lineOf('2', name, 'FAIL', `${host.displayName} does not answer`, host.texts.startFix),
    ),
    host.texts.startFix,
    limit,
  );
}

function gapText(gaps: readonly HostGap[]): string {
  return gaps.map((gap) => gap.summary).join('; ');
}

function coreContract(core: SessionHost, host: HostWords, limit: CheckLimit): Op<CheckLine> {
  const name = `${host.displayName} contract`;
  return checked(
    '2b',
    name,
    map(core.gaps(), (gaps) => {
      const text = gapText(gaps);
      return text === ''
        ? lineOf('2b', name, 'OK', 'every method and field is there')
        : lineOf('2b', name, 'FAIL', text, host.texts.decodeFix);
    }),
    host.texts.decodeFix,
    limit,
  );
}

function ghLogin(tracker: CheckDeps['tracker'], limit: CheckLimit): Op<CheckLine> {
  const name = 'gh login';
  return checked(
    '3',
    name,
    map(tracker.login(), (login) =>
      login.trim() === ''
        ? lineOf('3', name, 'FAIL', 'gh has no login', LOGIN_FIX)
        : lineOf('3', name, 'OK', login),
    ),
    LOGIN_FIX,
    limit,
  );
}

function ghWrite(
  tracker: CheckDeps['tracker'],
  login: string,
  repository: string,
  limit: CheckLimit,
): Op<CheckLine> {
  const name = 'gh may write';
  const fix = `ask an owner of ${repository} for write access`;
  return checked(
    '4',
    name,
    map(tracker.canWrite(), (may) =>
      may
        ? lineOf('4', name, 'OK', `${login} may push to ${repository}`)
        : lineOf('4', name, 'FAIL', `${login} may not push to ${repository}`, fix),
    ),
    fix,
    limit,
  );
}

export function configFixOf(found: readonly ConfigFinding[]): string {
  return found
    .map(
      (item) =>
        `git -C <main clone> config ${item.scope === 'worktree' ? '--worktree ' : ''}--unset-all '${item.key}'`,
    )
    .join('; ');
}

function cloneConfig(git: GitPort, mainClone: string, limit: CheckLimit): Op<CheckLine> {
  const name = 'main clone config';
  const fix = 'remove each key that can run code from the config of the main clone';
  return checked(
    '4b',
    name,
    map(git.configFindings(mainClone), (found) =>
      found.length === 0
        ? lineOf('4b', name, 'OK', 'no key that can run code')
        : lineOf(
            '4b',
            name,
            'FAIL',
            found.map((item) => `${item.scope} ${item.key}`).join('; '),
            configFixOf(found),
          ),
    ),
    fix,
    limit,
  );
}

function fetched(git: GitPort, limit: CheckLimit): Op<CheckLine> {
  return checked(
    '5',
    'fetch',
    map(git.fetch(), () => lineOf('5', 'fetch', 'OK', 'done')),
    undefined,
    limit,
  );
}

function cleanClone(git: GitPort, mainClone: string, limit: CheckLimit): Op<CheckLine> {
  const name = 'main clone clean';
  const fix = 'commit, move or remove these files in the main clone';
  return checked(
    '6',
    name,
    map(git.status(mainClone), (changed) => {
      if (changed.length === 0) return lineOf('6', name, 'OK', 'no changed file');
      const more =
        changed.length > DIRTY_LINES ? ` and ${String(changed.length - DIRTY_LINES)} more` : '';
      return lineOf('6', name, 'FAIL', `${changed.slice(0, DIRTY_LINES).join('; ')}${more}`, fix);
    }),
    fix,
    limit,
  );
}

function headAt(input: CheckInput, git: GitPort, clean: boolean, limit: CheckLimit): Op<CheckLine> {
  const name = `head at ${input.baseRef}`;
  const short = (sha: string): string => sha.slice(0, SHA_LENGTH);
  return checked(
    '7',
    name,
    op<{ errors: Failing }>('check-head')(async (ctx) => {
      const head = await ctx.use(git.head(input.mainClone));
      const base = await ctx.use(git.revParse(input.baseRef));
      if (base === undefined) {
        return lineOf('7', name, 'FAIL', `${input.baseRef} does not exist`, 'git fetch origin');
      }
      if (head === base) return lineOf('7', name, 'OK', short(head));
      if (!clean) {
        return lineOf('7', name, 'FAIL', `head is not on ${input.baseRef} and the clone is dirty`);
      }
      const target = short(base);
      return lineOf(
        '7',
        name,
        'OK',
        input.dryRun ? `would move to ${target}` : `will move to ${target} after go`,
      );
    }),
    undefined,
    limit,
  );
}

function workOrderTask(input: CheckInput, git: GitPort, limit: CheckLimit): Op<CheckLine> {
  const name = 'work order task';
  return checked(
    '7b',
    name,
    map(git.showFile(input.baseRef, input.config.workOrderTask), (text) =>
      text === undefined
        ? lineOf('7b', name, 'FAIL', `${input.baseRef} holds no work order task`, BASE_REF_FIX)
        : lineOf('7b', name, 'OK', `found on ${input.baseRef}`),
    ),
    BASE_REF_FIX,
    limit,
  );
}

function modelsPolicy(input: CheckInput, git: GitPort, limit: CheckLimit): Op<PolicyRead> {
  const name = 'models policy';
  const failed = (detail: string, fix?: string): PolicyRead => ({
    line: lineOf('7c', name, 'FAIL', detail, fix),
    policy: undefined,
  });
  const read = op<{ errors: Failing }>('check-policy')(async (ctx) => {
    const text = await ctx.use(git.showFile(input.baseRef, input.config.modelsFile));
    if (text === undefined) return failed(`${input.baseRef} holds no models file`, BASE_REF_FIX);
    const parsed = policyOf(text);
    if (parsed.kind === 'failure') return failed(parsed.error.message, parsed.error.fix);
    const detail = `${String(parsed.value.vendors.length)} vendors, review model ${parsed.value.reviewModel}`;
    return { line: lineOf('7c', name, 'OK', detail), policy: parsed.value };
  });
  const guarded = orElse(read, (error) =>
    constant('check-policy-failed', failed(firstLine(error.message))),
  );
  return within(guarded, failed(lateLine('7c', name, 'FAIL', limit).detail), limit);
}

function coreLines(
  deps: Pick<CheckDeps, 'core' | 'host'>,
  add: (line: CheckLine) => CheckLine,
  limit: CheckLimit,
): Op<string | undefined> {
  const { core, host } = deps;
  return op('core-lines')(async (ctx) => {
    const installed = add(await ctx.use(coreInstalled(core, host, limit)));
    if (installed.level !== 'OK') return undefined;
    add(await ctx.use(coreAnswers(core, host, limit)));
    add(await ctx.use(coreContract(core, host, limit)));
    return installed.detail;
  });
}

export function runChecks(input: CheckInput, deps: CheckDeps): Op<MachineReport> {
  return op('run-checks')(async (ctx) => {
    const limits = limitsOf(input.config);
    const lines: CheckLine[] = [];
    const add = (line: CheckLine): CheckLine => {
      lines.push(line);
      return line;
    };
    add(cleanEnvironmentLine(input.env));
    if (!input.dryRun) add(shellLine(input.env));
    const coreVersion = input.dryRun
      ? undefined
      : await ctx.use(coreLines(deps, add, limits.general));
    const loginLine = add(await ctx.use(ghLogin(deps.tracker, limits.general)));
    const login = loginLine.level === 'OK' ? loginLine.detail : undefined;
    if (login !== undefined)
      add(await ctx.use(ghWrite(deps.tracker, login, input.repository, limits.general)));
    add(await ctx.use(cloneConfig(deps.git, input.mainClone, limits.general)));
    if (deps.gateStart !== undefined) {
      add(await ctx.use(gateStartLine(input, deps.gateStart)));
    }
    add(await ctx.use(fetched(deps.git, limits.fetch)));
    const clean =
      add(await ctx.use(cleanClone(deps.git, input.mainClone, limits.general))).level === 'OK';
    const baseLine = add(await ctx.use(headAt(input, deps.git, clean, limits.general)));
    let policy: ModelsPolicy | undefined;
    if (baseLine.level === 'OK') {
      add(await ctx.use(workOrderTask(input, deps.git, limits.general)));
      const read = await ctx.use(modelsPolicy(input, deps.git, limits.general));
      add(read.line);
      ({ policy } = read);
    }
    const registry = deps.harnesses(policy?.listedIDs ?? []);
    const harnesses = await ctx.use(
      harnessChecks({
        harnesses: registry,
        policy,
        coreDouble: input.coreDouble && isCoreDouble(coreVersion),
        hostName: deps.host.displayName,
        dryRun: input.dryRun,
        env: input.env,
        restart: input.restart === true,
        limit: limits.general,
      }),
    );
    lines.push(...harnesses.lines);
    const telemetry = await ctx.use(
      telemetryStep(
        {
          config: input.config,
          mainClone: input.mainClone,
          dryRun: input.dryRun,
          roster: harnesses.usable.map((item) => item.harness.displayName),
          known: registry.map((item) => item.displayName),
          limit: limits.telemetry,
        },
        deps.exec,
      ),
    );
    lines.push(telemetry.line);
    return {
      lines,
      login,
      coreVersion,
      policy,
      usable: harnesses.usable,
      leftOut: harnesses.leftOut,
      telemetry: telemetry.ok,
      telemetryEnabled: telemetry.enabled,
    };
  });
}

export function firstStop(report: MachineReport): CheckLine | undefined {
  return report.lines.find((line) => line.stops);
}
