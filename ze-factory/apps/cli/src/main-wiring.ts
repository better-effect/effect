import path from 'node:path';
import { err, NamedError, ok } from '@better-effect/kernel';
import type { Op, Result, SyncResult } from '@better-effect/kernel';
import { exitCodeOf, failLine, HOME_FILES, instanceIDOf } from '@better-effect/zf-model';
import type {
  ActsFor,
  Command,
  DeniedVariables,
  Environment,
  GitError,
  GitTimes,
  HarnessID,
  RetentionConfig,
  GhBudgetConfig,
  StartPlan,
  TrackerTimes,
} from '@better-effect/zf-model';
import type { HarnessFactory, HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { Exec, TrackerPort } from '@better-effect/zf-ports';
import { instanceHomeOf } from '@better-effect/zf-director';
import type { DailyReport } from '@better-effect/zf-director';
import { withOwnLogin } from '@better-effect/tools-pick';
import { PLAIN_GIT, gitPort, mainCloneOf } from '@better-effect/zf-git';
import type { GitInput } from '@better-effect/zf-git';
import type { HostConnectInput } from '@better-effect/zf-session-host-contract';
import type { BoardInput, GhLogin, TrackerInput } from '@better-effect/zf-tracker-github';
import { deniedOfFactories } from './cli-harnesses.ts';
import type { ContributeDeps, ContributeError } from './cli.ts';
import { pathsOf } from '@better-effect/zf-otel-setup';
import { dailyChecksOf } from './daily-checks-of.ts';
import type { PriceSource } from './cli-types.ts';

export const NO_SCRATCH = 'scratch';

export class ContributeExit extends NamedError('ContributeExit')<{
  readonly code: number;
  readonly line: string;
}> {}

export interface PhaseOneInput {
  readonly factories: readonly HarnessFactory[];
  readonly base: Environment;
  readonly buildExec: (base: Environment, input: { readonly denied: DeniedVariables }) => Exec;
}

export interface PhaseOne {
  readonly exec: Exec;
  readonly denied: DeniedVariables;
  readonly ids: readonly HarnessID[];
  readonly plugins: readonly HarnessPlugin[];
}

export function withLogin<A, R extends readonly unknown[]>(
  make: (repository: string, trustedLogins: readonly string[], ...rest: R) => A,
  login: string,
): (repository: string, trustedLogins: readonly string[], ...rest: R) => A {
  return (repository, trustedLogins, ...rest) =>
    make(repository, withOwnLogin({ trustedLogins }, login).trustedLogins, ...rest);
}

export function reportOf(
  warn: (line: string) => void,
): (result: Result<number, ContributeExit>) => void {
  return (result) => {
    if (result.kind === 'failure' && result.error.line !== '') {
      warn(result.error.line);
    } else if (result.kind === 'defect') {
      warn(`contribute: fault: ${String(result.defect)}`);
    }
  };
}

export function lineOf(error: ContributeError): string {
  switch (error.name) {
    case 'Declined':
      return '';
    case 'CheckFailed':
      return failLine(error.message, error.fix);
    case 'UsageError':
    case 'DirectorRunning':
    case 'StateError':
      return failLine(error.message, '');
    default:
      return error satisfies never;
  }
}

export function toExit(error: ContributeError): ContributeExit {
  return new ContributeExit({ code: exitCodeOf(error), line: lineOf(error) });
}

export function phaseOne(input: PhaseOneInput): SyncResult<PhaseOne, ContributeExit> {
  const probed = deniedOfFactories(input.factories);
  if (probed.impure.length > 0) {
    return err(
      new ContributeExit({
        code: 1,
        line: `contribute: harness ${probed.impure.join(', ')} runs a command while it is built`,
      }),
    );
  }
  return ok({
    exec: input.buildExec(input.base, { denied: probed.denied }),
    denied: probed.denied,
    ids: probed.ids,
    plugins: probed.plugins,
  });
}

export function trackerInputOf(
  parts: {
    readonly home: string;
    readonly exec: Exec;
    readonly remoteRefs: TrackerInput['remoteRefs'];
    readonly claimRefs?: TrackerInput['claimRefs'];
    readonly restAssign?: boolean;
    readonly questionScan?: TrackerInput['questionScan'];
  },
  repository: string,
  trustedLogins: readonly string[],
  timeoutMs?: number,
  budget?: GhBudgetConfig,
): TrackerInput {
  return {
    repository,
    trustedLogins,
    command: ['gh'],
    remoteRefs: parts.remoteRefs,
    ...(parts.claimRefs === undefined ? {} : { claimRefs: parts.claimRefs }),
    ...(parts.restAssign === undefined ? {} : { restAssign: parts.restAssign }),
    bodyFolder: path.join(parts.home, HOME_FILES.bodies),
    etagFile: path.join(parts.home, HOME_FILES.etags),
    ...(parts.questionScan === undefined
      ? {}
      : {
          questionScan: parts.questionScan,
          questionFile: path.join(parts.home, HOME_FILES.questionScan),
        }),
    exec: parts.exec,
    ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
    ...(budget === undefined ? {} : { budget }),
  };
}

function actsForPart(actsFor: ActsFor | undefined): Pick<TrackerInput, 'actsFor'> {
  return actsFor === undefined || Object.keys(actsFor).length === 0 ? {} : { actsFor };
}

export function appPartOf(
  login: Pick<GhLogin, 'actor' | 'actsFor' | 'rotates'>,
  userExec: Exec,
): Pick<TrackerInput, 'actsFor' | 'app'> {
  const actsFor = actsForPart(login.actsFor());
  return login.rotates() ? { ...actsFor, app: { userExec, actor: login.actor } } : actsFor;
}

export function boardInputOf(
  env: BoardInput['env'],
  repository: string,
  trustedLogins: readonly string[],
  login?: Pick<GhLogin, 'named' | 'token'> & Partial<Pick<GhLogin, 'actsFor'>>,
  times?: TrackerTimes,
  tracker?: BoardInput['tracker'],
): BoardInput {
  const details = times?.rereadLeftBlockers === true ? { rereadLeftBlockers: true } : undefined;
  const base = {
    repository,
    env,
    trustedLogins,
    ...actsForPart(login?.actsFor?.()),
    ...(tracker === undefined ? {} : { tracker }),
    ...(details === undefined ? {} : { details }),
  };
  return login?.named() === true ? { ...base, token: login.token } : base;
}

export function gitInputOf(
  parts: { readonly mainClone: string; readonly exec: Exec; readonly env: Environment },
  repository: string,
  times?: GitTimes,
  defaultBranch?: string,
): GitInput {
  return {
    mainClone: parts.mainClone,
    exec: parts.exec,
    env: parts.env,
    network: { kind: 'repository', repository },
    ...(times === undefined ? {} : { times }),
    ...(defaultBranch === undefined || defaultBranch === '' ? {} : { defaultBranch }),
  };
}

export function mainCloneIn(parts: {
  readonly exec: Exec;
  readonly env: Environment;
}): (cwd: string) => Op<string, GitError> {
  return (cwd) => mainCloneOf({ cwd, exec: parts.exec, env: parts.env });
}

export function hostInputOf(
  parts: Omit<HostConnectInput, 'instance'>,
  home: string,
): HostConnectInput {
  return { ...parts, instance: instanceIDOf(instanceHomeOf(home)) };
}

const BYTES_PER_MB = 1_048_576;

export function retentionOf(retention: Pick<RetentionConfig, 'eventsRotateMb' | 'eventsKeep'>): {
  readonly rotateBytes: number;
  readonly keep: number;
} {
  return { rotateBytes: retention.eventsRotateMb * BYTES_PER_MB, keep: retention.eventsKeep };
}

export function gitMakerOf(parts: {
  readonly exec: Exec;
  readonly env: Environment;
  readonly program?: Command;
}): ContributeDeps['git'] {
  return (clone, repository, extras) =>
    gitPort({
      ...gitInputOf(
        { mainClone: clone, exec: parts.exec, env: parts.env },
        repository,
        extras?.times,
        extras?.defaultBranch,
      ),
      command: extras?.times?.direct === true ? (parts.program ?? PLAIN_GIT) : PLAIN_GIT,
    });
}

export interface DailyWiringInput {
  readonly plan: StartPlan;
  readonly plugins: readonly HarnessPlugin[];
  readonly prices: PriceSource;
  readonly now: () => number;
  readonly exec: Exec;
  readonly tracker: (repository: string, trustedLogins: readonly string[]) => TrackerPort;
  readonly env?: Environment;
}

export function dailyChecksFor(input: DailyWiringInput): () => Op<DailyReport> {
  const { plan } = input;
  return dailyChecksOf({
    plugins: input.plugins,
    prices: input.prices,
    now: input.now,
    exec: input.exec,
    config: plan.config,
    mainClone: plan.mainClone,
    tracker: withLogin(input.tracker, plan.login)(plan.repository, plan.config.trustedLogins),
    ...(input.env === undefined ? {} : { telemetryFolder: pathsOf(input.env).base }),
  });
}
