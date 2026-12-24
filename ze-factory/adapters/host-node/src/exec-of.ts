import { timeout } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { execCall, HOST } from './airlocks/exec-call.ts';
import { endLiveGroups } from './exec-force.ts';
import { KILL_GRACE_MS } from '@better-effect/zf-model';
import type { ExecError, DeniedVariables, Environment } from '@better-effect/zf-model';
import { timeoutFailure } from './exec-run.ts';
import type { ExecHost } from './exec-run.ts';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';

export interface ExecOptions {
  readonly killGrace?: number;
  readonly denied?: DeniedVariables;
  readonly pipeGrace?: number;
}

interface Ending {
  readonly run: PromiseWithResolvers<void>;
  output: ExecOutput | undefined;
}

function untilEnded(command: Op<ExecOutput, ExecError>, ending: Ending): Op<ExecOutput, ExecError> {
  return op<{ errors: ExecError }>('exec-until-ended')(async (ctx) => {
    try {
      return await ctx.use(command);
    } finally {
      ending.run.resolve();
    }
  });
}

function afterDeadline(input: ExecInput, ending: Ending): Op<ExecOutput, ExecError> {
  return op<{ errors: ExecError }>('exec-after-deadline')(async (ctx) => {
    await ending.run.promise;
    return ending.output ?? ctx.fail(timeoutFailure(input));
  });
}

function hostOf(options: ExecOptions): ExecHost {
  return options.pipeGrace === undefined ? HOST : { ...HOST, pipeGrace: options.pipeGrace };
}

export function execOf(base: Environment, options: ExecOptions = {}): Exec {
  const grace = options.killGrace ?? KILL_GRACE_MS;
  return (input) =>
    op<{ errors: ExecError }>('exec')(async (ctx) => {
      const ending: Ending = { run: Promise.withResolvers<void>(), output: undefined };
      const command = execCall(base, grace, input, options.denied, hostOf(options), (output) => {
        ending.output = output;
      });
      return ctx.use(
        timeout(untilEnded(command, ending), input.timeout, {
          orElse: () => afterDeadline(input, ending),
        }),
      );
    });
}

export const FORCE_END_MS = 2000;

export function endLiveExecGroups(boundMs: number = FORCE_END_MS): number {
  return endLiveGroups(HOST, boundMs);
}
