import path from 'node:path';
import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StartDeps } from '@better-effect/zf-gates';
import { firstStop } from './checks.ts';
import type { MachineReport } from './checks.ts';
import type { ContributeDeps, ContributeEnd } from './cli-types.ts';
import { CheckFailed } from '@better-effect/zf-model';
import type { DirectorConfig, StateError } from '@better-effect/zf-model';
import { repositoryOf } from '@better-effect/zf-eligibility';
import type { DirectorFiles } from '@better-effect/zf-ports';
import type { SessionHost, SessionHostProfile } from '@better-effect/zf-session-host-contract';

function constant<A>(name: string, value: A): Op<A> {
  return op(name)(async () => {
    const resolved = await Promise.resolve(value);
    return resolved;
  });
}

export function coreGaps(
  input: { readonly core: SessionHost; readonly host: SessionHostProfile },
  say: (line: string) => void,
): Op<ContributeEnd> {
  const { core, host } = input;
  const reported = map(core.gaps(), (gaps): ContributeEnd => {
    const clean = gaps.length === 0;
    for (const gap of gaps) {
      for (const line of gap.lines) say(`${host.displayName} contract: ${line}`);
    }
    if (clean) say(`${host.displayName} contract: every method and field is there`);
    return { kind: 'done', code: clean ? 0 : 1 };
  });
  return orElse(reported, (error): Op<ContributeEnd> => {
    say(`${host.displayName} contract: ${error.message}`);
    return constant('core-contract-failed', { kind: 'done', code: 1 });
  });
}

export function repositoryOfClone(
  mainClone: string,
  config: DirectorConfig,
  files: DirectorFiles,
): Op<string, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('read-repository')(async (ctx) => {
    const file = path.join(mainClone, config.repositoryFile);
    const text = await ctx.use(files.readText(file));
    const named = repositoryOf(text ?? '');
    return named.kind === 'ok' ? named.value : ctx.fail(named.error);
  });
}

function stopped(report: MachineReport): CheckFailed | undefined {
  const line = firstStop(report);
  return line === undefined
    ? undefined
    : new CheckFailed({
        check: line.name,
        message: `${line.name}: ${line.detail}`,
        fix: line.fix ?? '',
        ...(line.outage === true ? { outage: true } : {}),
      });
}

export function gateStartOf(deps: ContributeDeps): { readonly gateStart?: StartDeps } {
  const { gatePrograms } = deps;
  return gatePrograms === undefined
    ? {}
    : {
        gateStart: {
          exists: (file) => deps.files.exists(file),
          readText: (file) => deps.files.readText(file),
          programFound: gatePrograms,
        },
      };
}

export function checkedOf(
  report: MachineReport,
): CheckFailed | { readonly login: string; readonly policy: NonNullable<MachineReport['policy']> } {
  const failure = stopped(report);
  if (failure !== undefined) return failure;
  const { login, policy } = report;
  return login === undefined || policy === undefined
    ? new CheckFailed({ check: 'checks', message: 'the checks gave no login', fix: '' })
    : { login, policy };
}
