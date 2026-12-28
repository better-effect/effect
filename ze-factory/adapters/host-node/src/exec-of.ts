import { scope, timeout } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { EXEC_GROUPS, execCall, HOST } from './airlocks/exec-call.ts';
import type { TraceParent } from './exec-environment.ts';
import { endLiveGroups } from './exec-force.ts';
import { KILL_GRACE_MS } from '@better-effect/zf-model';
import type { ExecError, DeniedVariables, Environment } from '@better-effect/zf-model';
import { timeoutFailure } from './exec-failures.ts';
import type { ExecHost } from './exec-run.ts';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';

export interface ExecOptions {
  readonly killGrace?: number;
  readonly denied?: DeniedVariables;
  readonly pipeGrace?: number;
  readonly host?: ExecHost;
  readonly traceParent?: TraceParent;
}

function late(): Op<undefined> {
  return op('exec-late')(async () => Promise.resolve(undefined));
}

function endedInLimit(
  call: Op<ExecOutput, ExecError>,
  limit: number,
): Op<ExecOutput | undefined, ExecError> {
  return scope<ExecOutput | undefined, ExecError>(
    async (commands) => {
      const done = await commands.spawn(timeout(call, limit, { orElse: late })).done;
      return done.kind === 'ok' ? done.value : undefined;
    },
    { onExit: 'join' },
  );
}

function hostOf(options: ExecOptions): ExecHost {
  const host = options.host ?? HOST;
  return options.pipeGrace === undefined ? host : { ...host, pipeGrace: options.pipeGrace };
}

export function execOf(base: Environment, options: ExecOptions = {}): Exec {
  const grace = options.killGrace ?? KILL_GRACE_MS;
  return (input) =>
    op<{ errors: ExecError }>('exec')(async (ctx) => {
      const clean: { output: ExecOutput | undefined } = { output: undefined };
      const call = execCall(
        base,
        grace,
        input,
        options.denied,
        hostOf(options),
        (output) => {
          clean.output = output;
        },
        options.traceParent,
      );
      const output = await ctx.use(endedInLimit(call, input.timeout));
      return output ?? clean.output ?? ctx.fail(timeoutFailure(input));
    });
}

export function liveExecGroups(): number {
  return EXEC_GROUPS.list().length;
}

export const FORCE_END_MS = 2000;

export function endLiveExecGroups(boundMs: number = FORCE_END_MS): number {
  return endLiveGroups(HOST, boundMs);
}
