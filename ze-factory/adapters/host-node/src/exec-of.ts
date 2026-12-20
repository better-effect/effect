import { timeout } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { execCall } from './airlocks/exec-call.ts';
import { KILL_GRACE_MS } from '@better-effect/zf-model/internal/constants.ts';
import type { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import { timeoutFailure } from './exec-run.ts';
import type { DeniedVariables } from '@better-effect/zf-model/internal/guarded-env.ts';
import type { Environment } from '@better-effect/zf-model/internal/model.ts';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports/internal/exec.ts';

export interface ExecOptions {
  readonly killGrace?: number;
  readonly denied?: DeniedVariables;
}

function timedOut(input: ExecInput): Op<ExecOutput, ExecError> {
  return op<{ errors: ExecError }>('exec-timed-out')(async (ctx) =>
    Promise.resolve(ctx.fail(timeoutFailure(input))),
  );
}

export function execOf(base: Environment, options: ExecOptions = {}): Exec {
  const grace = options.killGrace ?? KILL_GRACE_MS;
  return (input) =>
    op<{ errors: ExecError }>('exec')(async (ctx) =>
      ctx.use(
        timeout(execCall(base, grace, input, options.denied), input.timeout, {
          orElse: () => timedOut(input),
        }),
      ),
    );
}
