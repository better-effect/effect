import type { ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';
import { DEFAULT_CLOCK } from '@better-effect/kernel';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import { ExecError, NO_DENIED, withoutDenied } from '@better-effect/zf-model';
import type { DeniedVariables, Environment } from '@better-effect/zf-model';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';

export const EXEC_OUTPUT_LIMIT = 268_435_456;
export const EXEC_COLOR_OFF = 'FORCE_COLOR';
export const EXEC_COLOR_CLASH = 'NO_COLOR';
export const STOP_POLL_MS = 100;
export const PIPE_GRACE_MS = 500;
const PIPE_POLL_MS = 10;
const MISSING_PROGRAM = 'ENOENT';

export interface ExecHost {
  readonly spawn: (input: ExecInput, env: NodeJS.ProcessEnv) => ChildProcess;
  readonly append: (file: string, text: string) => void;
  readonly signalGroup: (pid: number, signal: NodeJS.Signals | 0) => 'sent' | 'gone';
}

interface Running {
  readonly host: ExecHost;
  readonly input: ExecInput;
  readonly child: ChildProcess;
  readonly grace: number;
  failure: ExecError | undefined;
  closed: boolean;
  exited: boolean;
  pipesClosed: boolean;
  killer: Promise<void> | undefined;
  bytes: number;
  stdout: string;
  stderr: string;
}

export function environmentOf(
  base: Environment,
  patch: Environment | undefined,
  denied: DeniedVariables = NO_DENIED,
): NodeJS.ProcessEnv {
  const merged: Environment = {
    ...withoutDenied(base, denied),
    ...patch,
    [EXEC_COLOR_OFF]: '0',
    [EXEC_COLOR_CLASH]: undefined,
  };
  return Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
}

function commandOf(input: ExecInput): readonly string[] {
  return [input.command, ...input.args];
}

export function timeoutFailure(input: ExecInput): ExecError {
  return new ExecError({
    message: `${input.command}: no end after ${String(input.timeout)} ms`,
    command: commandOf(input),
    reason: 'timeout',
  });
}

export function failureOf(input: ExecInput, thrown: unknown): ExecError {
  if (thrown instanceof ExecError) return thrown;
  const missing = errorCode(thrown) === MISSING_PROGRAM;
  return new ExecError({
    message: `${input.command}: ${errorMessage(thrown)}`,
    command: commandOf(input),
    reason: missing || input.command === '' ? 'not-installed' : 'failed',
  });
}

function limitFailure(input: ExecInput): ExecError {
  return new ExecError({
    message: `${input.command}: output is larger than ${String(EXEC_OUTPUT_LIMIT)} bytes`,
    command: commandOf(input),
    reason: 'failed',
  });
}

function stoppedFailure(input: ExecInput): ExecError {
  return new ExecError({
    message: `${input.command}: stopped, the run no longer owns its worktree`,
    command: commandOf(input),
    reason: 'failed',
  });
}

function groupGone(running: Running): boolean {
  const pid = running.child.pid;
  return pid === undefined || running.host.signalGroup(pid, 0) === 'gone';
}

async function killLater(running: Running): Promise<void> {
  for (let waited = 0; waited < running.grace; waited += STOP_POLL_MS) {
    if (groupGone(running)) return;
    await DEFAULT_CLOCK.sleep(STOP_POLL_MS);
  }
  const pid = running.child.pid;
  if (pid !== undefined && !groupGone(running)) running.host.signalGroup(pid, 'SIGKILL');
}

function stop(running: Running, failure: ExecError | undefined): void {
  running.failure ??= failure;
  if (running.killer !== undefined) return;
  const pid = running.child.pid;
  if (pid !== undefined && !running.exited) running.host.signalGroup(pid, 'SIGTERM');
  running.killer = killLater(running);
}

function collect(running: Running, which: 'stdout' | 'stderr', chunk: string): void {
  running.bytes += Buffer.byteLength(chunk);
  if (running.bytes > EXEC_OUTPUT_LIMIT) {
    stop(running, limitFailure(running.input));
  } else if (running.input.logFile === undefined) {
    running[which] += chunk;
  } else {
    running.host.append(running.input.logFile, chunk);
  }
}

function watch(running: Running, stream: Readable | null, which: 'stdout' | 'stderr'): void {
  stream?.setEncoding('utf8');
  stream?.on('data', (chunk: string) => {
    collect(running, which, chunk);
  });
}

async function exiting(child: ChildProcess): Promise<number | null> {
  return new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
}

async function pipesDone(running: Running): Promise<void> {
  for (let waited = 0; waited < PIPE_GRACE_MS && !running.pipesClosed; waited += PIPE_POLL_MS) {
    await DEFAULT_CLOCK.sleep(PIPE_POLL_MS);
  }
  if (running.pipesClosed) return;
  running.child.stdout?.destroy();
  running.child.stderr?.destroy();
}

async function ending(running: Running): Promise<number | null> {
  const code = await exiting(running.child);
  running.exited = true;
  await pipesDone(running);
  return code;
}

function begin(host: ExecHost, input: ExecInput, env: NodeJS.ProcessEnv, grace: number): Running {
  const child = host.spawn(input, env);
  const running: Running = {
    host,
    input,
    child,
    grace,
    failure: undefined,
    closed: false,
    exited: false,
    pipesClosed: false,
    killer: undefined,
    bytes: 0,
    stdout: '',
    stderr: '',
  };
  watch(running, child.stdout, 'stdout');
  watch(running, child.stderr, 'stderr');
  child.once('exit', () => {
    running.exited = true;
  });
  child.once('close', () => {
    running.pipesClosed = true;
  });
  child.stdin?.on('error', () => undefined);
  child.stdin?.end(input.stdin ?? '');
  return running;
}

function isClosed(running: Running): boolean {
  return running.closed;
}

async function pollStop(running: Running, flag: { readonly aborted: boolean }): Promise<void> {
  while (!isClosed(running)) {
    await DEFAULT_CLOCK.sleep(STOP_POLL_MS);
    if (isClosed(running)) return;
    if (flag.aborted) {
      stop(running, stoppedFailure(running.input));
      return;
    }
  }
}

export async function runChild(
  host: ExecHost,
  input: ExecInput,
  env: NodeJS.ProcessEnv,
  grace: number,
  signal: AbortSignal,
): Promise<ExecOutput> {
  const running = begin(host, input, env, grace);
  const onAbort = (): void => {
    stop(running, undefined);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  const polling = input.abort === undefined ? undefined : pollStop(running, input.abort);
  try {
    const code = await ending(running);
    await running.killer;
    if (running.failure !== undefined) return await Promise.reject(running.failure);
    return { code: code ?? 1, stdout: running.stdout, stderr: running.stderr };
  } finally {
    running.closed = true;
    signal.removeEventListener('abort', onAbort);
    await polling;
  }
}
