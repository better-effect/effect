import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { airlock, panic, settleSync } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import type { Op } from '@better-effect/kernel';
import type { ExecError, DeniedVariables, Environment } from '@better-effect/zf-model';
import { environmentOf, failureOf, runChild } from '../exec-run.ts';
import type { ExecHost } from '../exec-run.ts';
import { NO_DENIED } from '@better-effect/zf-model';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';

const HOST: ExecHost = Object.freeze({
  spawn: (input: ExecInput, env: NodeJS.ProcessEnv) =>
    spawn(input.command, [...input.args], {
      cwd: input.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    }),
  signalGroup: (pid: number, signal: NodeJS.Signals | 0) => {
    const sent = settleSync(() => process.kill(-pid, signal));
    if (sent.kind === 'ok') return 'sent';
    const code = errorCode(sent.defect);
    return code === 'ESRCH' || code === 'EPERM' ? 'gone' : panic(sent.defect);
  },
  append: (file: string, text: string) => {
    appendFileSync(file, text);
  },
});

export function execCall(
  base: Environment,
  grace: number,
  input: ExecInput,
  denied: DeniedVariables = NO_DENIED,
  host: ExecHost = HOST,
): Op<ExecOutput, ExecError> {
  return airlock<ExecError>({
    classify: (thrown) => failureOf(input, thrown),
    retryOnError: false,
  })(async (signal) => {
    const output = await runChild(
      host,
      input,
      environmentOf(base, input.env, denied),
      grace,
      signal,
    );
    signal.throwIfAborted();
    return output;
  });
}
