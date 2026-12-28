import { all, map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  checked,
  constant,
  firstLine,
  lateLine,
  limitsOf,
  lineOf,
  softenedLine,
  within,
} from './check-line.ts';
import type { CheckLimit, CheckLimits, CheckLine, Failing } from './check-line.ts';
import type { DirectorConfig, Environment } from '@better-effect/zf-model';
import { harnessModels, harnessProbes, toleratedChecks } from './harness-checks.ts';
import type { HarnessChecksInput, UsableHarness } from './harness-checks.ts';
import { policyOf } from '@better-effect/zf-eligibility';
import type { ModelsPolicy } from '@better-effect/zf-eligibility';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { ConfigFinding, Exec, GitPort, IssueTrackerPort } from '@better-effect/zf-ports';
import type { SessionHost, SessionHostProfile } from '@better-effect/zf-session-host-contract';
import { cleanEnvironmentLine, shellLine } from './check-env-lines.ts';
import { coreChain, ghChain } from './check-core-gh.ts';
import type { Chain, GhOutage } from './check-core-gh.ts';
import { telemetryRoster, telemetrySkips, telemetryStep } from './telemetry-check.ts';
import { gateStartLine } from './gate-start-line.ts';
import type { StartDeps } from '@better-effect/zf-gates';

export type { CheckID, CheckLevel, CheckLine } from './check-line.ts';
export type { UsableHarness } from './harness-checks.ts';
export { LOGIN_FIX } from './check-core-gh.ts';
export { cleanEnvironmentLine, SHELL_FIX, shellLine } from './check-env-lines.ts';

export const BASE_REF_FIX = 'git fetch origin, or pass --base-ref with a ref that holds this file';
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
  readonly outage?: GhOutage;
}
export interface CheckDeps {
  readonly core: SessionHost;
  readonly host: Pick<SessionHostProfile, 'displayName' | 'texts'>;
  readonly tracker: Pick<IssueTrackerPort, 'login' | 'canWrite'>;
  readonly git: GitPort;
  readonly exec: Exec;
  readonly harnesses: (listedIDs: readonly string[]) => readonly HarnessPlugin[];
  readonly gateStart?: StartDeps;
  readonly say?: (line: string) => void;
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

function gitChain(
  input: CheckInput,
  deps: Pick<CheckDeps, 'git' | 'gateStart'>,
  limits: CheckLimits,
): Op<Chain<ModelsPolicy | undefined>> {
  return op('git-chain')(async (ctx) => {
    const lines: CheckLine[] = [
      await ctx.use(cloneConfig(deps.git, input.mainClone, limits.general)),
    ];
    if (deps.gateStart !== undefined)
      lines.push(await ctx.use(gateStartLine(input, deps.gateStart)));
    const fetchLine = await ctx.use(fetched(deps.git, limits.fetch));
    lines.push(input.restart === true ? softenedLine(fetchLine) : fetchLine);
    const clean = await ctx.use(cleanClone(deps.git, input.mainClone, limits.general));
    lines.push(clean);
    const baseLine = await ctx.use(headAt(input, deps.git, clean.level === 'OK', limits.general));
    lines.push(baseLine);
    if (baseLine.level !== 'OK') return { lines, value: undefined };
    const [order, read] = await ctx.use(
      all([
        workOrderTask(input, deps.git, limits.general),
        modelsPolicy(input, deps.git, limits.general),
      ]),
    );
    return { lines: [...lines, order, read.line], value: read.policy };
  });
}

function sayOf(deps: CheckDeps): Pick<CheckLimit, 'say'> {
  return deps.say === undefined ? {} : { say: deps.say };
}

export function runChecks(input: CheckInput, deps: CheckDeps): Op<MachineReport> {
  return op('run-checks')(async (ctx) => {
    const limits = limitsOf(input.config);
    const head: CheckLine[] = [cleanEnvironmentLine(input.env)];
    if (!input.dryRun) head.push(shellLine(input.env));
    const [core, gh, git] = await ctx.use(
      all([
        coreChain(deps, input.dryRun, limits.general),
        ghChain(deps, input.repository, { ...limits.general, ...sayOf(deps) }, input.outage),
        gitChain(input, deps, limits),
      ]),
    );
    const { value: coreVersion } = core;
    const { value: login } = gh;
    const { value: policy } = git;
    const registry = deps.harnesses(policy?.listedIDs ?? []);
    const probeInput: HarnessChecksInput = {
      harnesses: registry,
      policy,
      coreDouble: input.coreDouble && isCoreDouble(coreVersion),
      hostName: deps.host.displayName,
      dryRun: input.dryRun,
      env: input.env,
      restart: input.restart === true,
      limit: limits.general,
    };
    const staged = await ctx.use(harnessProbes(probeInput));
    const harnesses = toleratedChecks(probeInput, await ctx.use(harnessModels(probeInput, staged)));
    const telemetry = await ctx.use(
      telemetryStep(
        {
          config: input.config,
          mainClone: input.mainClone,
          dryRun: input.dryRun,
          roster: telemetryRoster(harnesses.usable.map((item) => item.harness)),
          known: registry.map((item) => item.displayName),
          skips: telemetrySkips(registry),
          limit: limits.telemetry,
        },
        deps.exec,
      ),
    );
    return {
      lines: [
        ...head,
        ...core.lines,
        ...gh.lines,
        ...git.lines,
        ...harnesses.lines,
        telemetry.line,
      ],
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
