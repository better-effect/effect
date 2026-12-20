import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import { environmentOf, failureOf, runChild } from '../exec-run.ts';
import type { ExecHost } from '../exec-run.ts';
import { NO_DENIED } from '@better-effect/zf-model/internal/guarded-env.ts';
import type { DeniedVariables } from '@better-effect/zf-model/internal/guarded-env.ts';
import type { Environment } from '@better-effect/zf-model/internal/model.ts';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports/internal/exec.ts';

const HOST: ExecHost = Object.freeze({
  spawn: (input: ExecInput, env: NodeJS.ProcessEnv) =>
    spawn(input.command, [...input.args], { cwd: input.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] }),
  append: (file: string, text: string) => {
    appendFileSync(file, text);
  },
});

export function execCall(
  base: Environment,
  grace: number,
  input: ExecInput,
  denied: DeniedVariables = NO_DENIED,
): Op<ExecOutput, ExecError> {
  return airlock<ExecError>({
    classify: (thrown) => failureOf(input, thrown),
    retryOnError: false,
  })(async (signal) => {
    const output = await runChild(
      HOST,
      input,
      environmentOf(base, input.env, denied),
      grace,
      signal,
    );
    signal.throwIfAborted();
    return output;
  });
}
