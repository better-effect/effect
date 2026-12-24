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

function timedOut(input: ExecInput): Op<ExecOutput, ExecError> {
  return op<{ errors: ExecError }>('exec-timed-out')(async (ctx) =>
    Promise.resolve(ctx.fail(timeoutFailure(input))),
  );
}

function cleanEnd(output: ExecOutput): Op<ExecOutput, ExecError> {
  return op<{ errors: ExecError }>('exec-clean-end')(async () => Promise.resolve(output));
}

function hostOf(options: ExecOptions): ExecHost {
  return options.pipeGrace === undefined ? HOST : { ...HOST, pipeGrace: options.pipeGrace };
}

export function execOf(base: Environment, options: ExecOptions = {}): Exec {
  const grace = options.killGrace ?? KILL_GRACE_MS;
  return (input) =>
    op<{ errors: ExecError }>('exec')(async (ctx) => {
      const clean: { output: ExecOutput | undefined } = { output: undefined };
      return ctx.use(
        timeout(
          execCall(base, grace, input, options.denied, hostOf(options), (output) => {
            clean.output = output;
          }),
          input.timeout,
          {
            orElse: () => (clean.output === undefined ? timedOut(input) : cleanEnd(clean.output)),
          },
        ),
      );
    });
}

export const FORCE_END_MS = 2000;

export function endLiveExecGroups(boundMs: number = FORCE_END_MS): number {
  return endLiveGroups(HOST, boundMs);
}
