import { err, NamedError, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { exitCodeOf, failLine } from '@better-effect/zf-model/internal/errors.ts';
import type { DeniedVariables } from '@better-effect/zf-model/internal/guarded-env.ts';
import type { Environment, HarnessID } from '@better-effect/zf-model/internal/model.ts';
import type { HarnessFactory } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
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
  return ok({ exec: input.buildExec(input.base, { denied: probed.denied }), ids: probed.ids });
}
