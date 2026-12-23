import path from 'node:path';
import { err, NamedError, ok } from '@better-effect/kernel';
import type { Op, Result, SyncResult } from '@better-effect/kernel';
import { exitCodeOf, failLine, HOME_FILES, instanceIDOf } from '@better-effect/zf-model';
import type {
  DeniedVariables,
  Environment,
  GitError,
  GitTimes,
  HarnessID,
} from '@better-effect/zf-model';
import type { HarnessFactory, HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { Exec } from '@better-effect/zf-ports';
import { instanceHomeOf } from '@better-effect/zf-director';
import { withOwnLogin } from '@better-effect/tools-pick';
import { mainCloneOf } from '@better-effect/zf-git';
import type { GitInput } from '@better-effect/zf-git';
import type { HostConnectInput } from '@better-effect/zf-session-host-contract';
import type { BoardInput, TrackerInput } from '@better-effect/zf-tracker-github';
import { deniedOfFactories } from './cli-harnesses.ts';
import type { ContributeError } from './cli.ts';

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
  readonly ids: readonly HarnessID[];
  readonly plugins: readonly HarnessPlugin[];
}

export function withLogin<A>(
  make: (repository: string, trustedLogins: readonly string[]) => A,
  login: string,
): (repository: string, trustedLogins: readonly string[]) => A {
  return (repository, trustedLogins) =>
    make(repository, withOwnLogin({ trustedLogins }, login).trustedLogins);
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
    ids: probed.ids,
    plugins: probed.plugins,
  });
}

export function trackerInputOf(
  parts: {
    readonly home: string;
    readonly exec: Exec;
    readonly remoteRefs: TrackerInput['remoteRefs'];
  },
  repository: string,
  trustedLogins: readonly string[],
  timeoutMs?: number,
): TrackerInput {
  return {
    repository,
    trustedLogins,
    command: ['gh'],
    remoteRefs: parts.remoteRefs,
    bodyFolder: path.join(parts.home, HOME_FILES.bodies),
    exec: parts.exec,
    ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
  };
}

export function boardInputOf(
  env: BoardInput['env'],
  repository: string,
  trustedLogins: readonly string[],
): BoardInput {
  return { repository, env, trustedLogins };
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
