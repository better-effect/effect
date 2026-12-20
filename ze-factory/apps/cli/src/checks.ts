import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { checked, constant, firstLine, lateLine, lineOf, within } from './check-line.ts';
import type { CheckLine, Failing } from './check-line.ts';
import { checkCore } from '@better-effect/zf-session-host-herdr/internal/contract-gaps.ts';
import type { CoreGaps } from '@better-effect/zf-session-host-herdr/internal/contract-gaps.ts';
import { CORE_CODES } from '@better-effect/zf-model/internal/errors.ts';
import type { CoreError } from '@better-effect/zf-model/internal/errors.ts';
import { harnessChecks } from './harness-checks.ts';
import type { UsableHarness } from './harness-checks.ts';
import type { DirectorConfig, Environment } from '@better-effect/zf-model/internal/model.ts';
import { policyOf } from '@better-effect/zf-eligibility/internal/models-policy.ts';
import type { ModelsPolicy } from '@better-effect/zf-eligibility/internal/models-policy.ts';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
import type { GitPort } from '@better-effect/zf-ports/internal/git.ts';
import type { CorePort } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import { DEFAULT_SHELL, shellKindOf } from '@better-effect/zf-sessions/internal/session-env.ts';
import { telemetryStep } from './telemetry-check.ts';

export { checkCore };
export type {
  ContractGaps,
  CoreGaps,
} from '@better-effect/zf-session-host-herdr/internal/contract-gaps.ts';
export type { CheckID, CheckLevel, CheckLine } from './check-line.ts';
export type { UsableHarness } from './harness-checks.ts';

export const HC_FIX = 'install herdr-core (the hc command)';
export const CORE_START_FIX = 'start it with hc server start';
export const SHELL_FIX = 'start the runner from zsh, bash or fish';
export const DECODE_FIX = 'correct core-decode.ts for this version of herdr-core';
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
}
export interface CheckDeps {
  readonly core: CorePort;
  readonly tracker: Pick<TrackerPort, 'login' | 'canWrite'>;
  readonly git: GitPort;
  readonly exec: Exec;
  readonly harnesses: (listedIDs: readonly string[]) => readonly HarnessPlugin[];
}
export interface MachineReport {
  readonly lines: readonly CheckLine[];
  readonly login: string | undefined;
  readonly coreVersion: string | undefined;
  readonly policy: ModelsPolicy | undefined;
  readonly usable: readonly UsableHarness[];
  readonly telemetry: boolean;
  readonly telemetryEnabled?: string | undefined;
}

interface PolicyRead {
  readonly line: CheckLine;
  readonly policy: ModelsPolicy | undefined;
}

function coreInstalled(core: CorePort): Op<CheckLine> {
  const name = 'herdr-core installed';
  const found = map(core.version(), (version) => lineOf('1', name, 'OK', version));
  const failed = orElse(found, (error: CoreError) =>
    constant(
      'core-missing',
      error.code === CORE_CODES.notInstalled
        ? lineOf('1', name, 'FAIL', 'hc is not installed', HC_FIX)
        : lineOf('1', name, 'FAIL', firstLine(error.message)),
    ),
  );
  return within(failed, lateLine('1', name));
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

function coreAnswers(core: CorePort): Op<CheckLine> {
  const name = 'herdr-core answers';
  return checked(
    '2',
    name,
    map(core.answers(), (runs) =>
      runs
        ? lineOf('2', name, 'OK', 'yes')
        : lineOf('2', name, 'FAIL', 'herdr-core does not answer', CORE_START_FIX),
    ),
    CORE_START_FIX,
  );
}

function gapText(gaps: CoreGaps): string {
  return [
    ...(gaps.methods.length === 0 ? [] : [`missing methods: ${gaps.methods.join(', ')}`]),
    ...(gaps.fields.length === 0 ? [] : [`missing fields: ${gaps.fields.join(', ')}`]),
    ...(gaps.generation === undefined ? [] : [`generation ${String(gaps.generation)}`]),
  ].join('; ');
}

function coreContract(core: CorePort): Op<CheckLine> {
  const name = 'herdr-core contract';
  return checked(
    '2b',
    name,
    map(checkCore(core), (gaps) => {
      const text = gapText(gaps);
      return text === ''
        ? lineOf('2b', name, 'OK', 'every method and field is there')
        : lineOf('2b', name, 'FAIL', text, DECODE_FIX);
    }),
    DECODE_FIX,
  );
}

function ghLogin(tracker: CheckDeps['tracker']): Op<CheckLine> {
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
  );
}

function ghWrite(tracker: CheckDeps['tracker'], login: string, repository: string): Op<CheckLine> {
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
  );
}

function fetched(git: GitPort): Op<CheckLine> {
  return checked(
    '5',
    'fetch',
    map(git.fetch(), () => lineOf('5', 'fetch', 'OK', 'done')),
  );
}

function cleanClone(git: GitPort, mainClone: string): Op<CheckLine> {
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
  );
}

function headAt(input: CheckInput, git: GitPort, clean: boolean): Op<CheckLine> {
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
  );
}

function workOrderTask(input: CheckInput, git: GitPort): Op<CheckLine> {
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
  );
}

function modelsPolicy(input: CheckInput, git: GitPort): Op<PolicyRead> {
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
  return within(guarded, failed(lateLine('7c', name).detail));
}

function coreLines(core: CorePort, add: (line: CheckLine) => CheckLine): Op<string | undefined> {
  return op('core-lines')(async (ctx) => {
    const installed = add(await ctx.use(coreInstalled(core)));
    if (installed.level !== 'OK') return undefined;
    add(await ctx.use(coreAnswers(core)));
    add(await ctx.use(coreContract(core)));
    return installed.detail;
  });
}

export function runChecks(input: CheckInput, deps: CheckDeps): Op<MachineReport> {
  return op('run-checks')(async (ctx) => {
    const lines: CheckLine[] = [];
    const add = (line: CheckLine): CheckLine => {
      lines.push(line);
      return line;
    };
    add(cleanEnvironmentLine(input.env));
    if (!input.dryRun) add(shellLine(input.env));
    const coreVersion = input.dryRun ? undefined : await ctx.use(coreLines(deps.core, add));
    const loginLine = add(await ctx.use(ghLogin(deps.tracker)));
    const login = loginLine.level === 'OK' ? loginLine.detail : undefined;
    if (login !== undefined) add(await ctx.use(ghWrite(deps.tracker, login, input.repository)));
    add(await ctx.use(fetched(deps.git)));
    const clean = add(await ctx.use(cleanClone(deps.git, input.mainClone))).level === 'OK';
    const baseLine = add(await ctx.use(headAt(input, deps.git, clean)));
    let policy: ModelsPolicy | undefined;
    if (baseLine.level === 'OK') {
      add(await ctx.use(workOrderTask(input, deps.git)));
      const read = await ctx.use(modelsPolicy(input, deps.git));
      add(read.line);
      ({ policy } = read);
    }
    const registry = deps.harnesses(policy?.listedIDs ?? []);
    const harnesses = await ctx.use(
      harnessChecks({
        harnesses: registry,
        policy,
        coreDouble: input.coreDouble && isCoreDouble(coreVersion),
        dryRun: input.dryRun,
        env: input.env,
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
      telemetry: telemetry.ok,
      telemetryEnabled: telemetry.enabled,
    };
  });
}

export function firstStop(report: MachineReport): CheckLine | undefined {
  return report.lines.find((line) => line.stops);
}
