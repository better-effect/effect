import type { ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';
import { DEFAULT_CLOCK, settleSync } from '@better-effect/kernel';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import { ExecError, NO_DENIED, withoutDenied } from '@better-effect/zf-model';
import type { DeniedVariables, Environment } from '@better-effect/zf-model';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { descendantsOf, parseProcesses, treeSnapshot, verifiedTargets } from './process-tree.ts';
import type { ProcessEntry } from './process-tree.ts';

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
  readonly signalPid: (pid: number, signal: NodeJS.Signals | 0) => 'sent' | 'gone';
  readonly processesOf: () => string | undefined;
  readonly ownPid: number;
  readonly groups: LiveGroups;
  readonly pause: (ms: number) => void;
  readonly pipeGrace?: number;
}

export interface LiveGroups {
  readonly add: (pid: number) => void;
  readonly remove: (pid: number) => void;
  readonly list: () => readonly number[];
}

export function liveGroups(): LiveGroups {
  const live = new Set<number>();
  return {
    add: (pid) => {
      live.add(pid);
    },
    remove: (pid) => {
      live.delete(pid);
    },
    list: () => [...live],
  };
}

interface Running {
  readonly host: ExecHost;
  readonly input: ExecInput;
  readonly child: ChildProcess;
  readonly grace: number;
  failure: ExecError | undefined;
  tree: readonly ProcessEntry[];
  signalled: boolean;
  closed: boolean;
  exited: boolean;
  pipesClosed: boolean;
  logBroken: boolean;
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

function hangFailure(input: ExecInput, checkMs: number): ExecError {
  return new ExecError({
    message: `${input.command}: hung: no process of its tree changed in ${String(checkMs)} ms`,
    command: commandOf(input),
    reason: 'timeout',
  });
}

function logFailure(input: ExecInput, thrown: unknown): ExecError {
  return new ExecError({
    message: `${input.command}: its log cannot be written: ${errorMessage(thrown)}`,
    command: commandOf(input),
    reason: 'failed',
  });
}

function supervised(input: ExecInput): boolean {
  return input.gate !== undefined || input.heavy === true;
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

function treeGone(running: Running): boolean {
  return running.tree.every((entry) => running.host.signalPid(entry.pid, 0) === 'gone');
}

function signalTree(running: Running, signal: NodeJS.Signals): void {
  const fresh = parseProcesses(running.host.processesOf());
  const targets = verifiedTargets({
    snapshot: running.tree,
    fresh,
    ownPid: running.host.ownPid,
  });
  for (const target of targets) running.host.signalPid(target.pid, signal);
}

async function killLater(running: Running): Promise<void> {
  for (let waited = 0; waited < running.grace; waited += STOP_POLL_MS) {
    if (groupGone(running) && treeGone(running)) return;
    await DEFAULT_CLOCK.sleep(STOP_POLL_MS);
  }
  const pid = running.child.pid;
  if (pid !== undefined && !groupGone(running)) running.host.signalGroup(pid, 'SIGKILL');
  signalTree(running, 'SIGKILL');
}

function stop(running: Running, failure: ExecError | undefined): void {
  running.failure ??= failure;
  if (running.killer !== undefined) return;
  const pid = running.child.pid;
  if (pid !== undefined && !running.exited) {
    const listed = parseProcesses(running.host.processesOf());
    running.tree = descendantsOf(listed, pid);
    running.host.signalGroup(pid, 'SIGTERM');
    const targets = verifiedTargets({
      snapshot: running.tree,
      fresh: listed,
      ownPid: running.host.ownPid,
    });
    for (const target of targets) running.host.signalPid(target.pid, 'SIGTERM');
    running.signalled = true;
  }
  running.killer = killLater(running);
}

function appendOrStop(running: Running, file: string, chunk: string): void {
  if (running.logBroken) return;
  const written = settleSync(() => {
    running.host.append(file, chunk);
  });
  if (written.kind === 'ok') return;
  running.logBroken = true;
  stop(running, logFailure(running.input, written.defect));
}

function collect(running: Running, which: 'stdout' | 'stderr', chunk: string): void {
  running.bytes += Buffer.byteLength(chunk);
  if (running.bytes > EXEC_OUTPUT_LIMIT) {
    stop(running, limitFailure(running.input));
  } else if (running.input.logFile === undefined) {
    running[which] += chunk;
  } else {
    appendOrStop(running, running.input.logFile, chunk);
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

function endOrphans(running: Running): void {
  const pid = running.child.pid;
  if (pid === undefined || running.host.signalGroup(pid, 0) === 'gone') return;
  running.host.signalGroup(pid, 'SIGTERM');
  running.killer ??= killLater(running);
}

async function pipesDone(running: Running): Promise<void> {
  const limit = running.host.pipeGrace ?? PIPE_GRACE_MS;
  for (let waited = 0; waited < limit && !running.pipesClosed; waited += PIPE_POLL_MS) {
    await DEFAULT_CLOCK.sleep(PIPE_POLL_MS);
  }
  if (running.pipesClosed) return;
  if (supervised(running.input)) endOrphans(running);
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
    tree: [],
    signalled: false,
    closed: false,
    exited: false,
    pipesClosed: false,
    logBroken: false,
    killer: undefined,
    bytes: 0,
    stdout: '',
    stderr: '',
  };
  watch(running, child.stdout, 'stdout');
  watch(running, child.stderr, 'stderr');
  if (child.pid !== undefined) host.groups.add(child.pid);
  child.once('exit', () => {
    running.exited = true;
    if (child.pid !== undefined && !supervised(input)) host.groups.remove(child.pid);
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
      if (!running.exited) stop(running, stoppedFailure(running.input));
      return;
    }
  }
}

function readTree(running: Running): string | undefined {
  const pid = running.child.pid;
  return pid === undefined ? undefined : treeSnapshot(running.host.processesOf(), pid);
}

function isDone(running: Running): boolean {
  return running.closed || running.exited;
}

async function pollHang(running: Running, checkMs: number): Promise<void> {
  const polls = Math.max(1, Math.ceil(checkMs / STOP_POLL_MS));
  let seen = readTree(running);
  while (!isDone(running)) {
    for (let poll = 0; poll < polls && !isDone(running); poll += 1) {
      await DEFAULT_CLOCK.sleep(STOP_POLL_MS);
    }
    if (isDone(running)) return;
    const now = readTree(running);
    if (now !== undefined && now === seen) {
      stop(running, hangFailure(running.input, checkMs));
      return;
    }
    seen = now;
  }
}

export async function runChild(
  host: ExecHost,
  input: ExecInput,
  env: NodeJS.ProcessEnv,
  grace: number,
  signal: AbortSignal,
  onClean: (output: ExecOutput) => void = () => undefined,
): Promise<ExecOutput> {
  const running = begin(host, input, env, grace);
  const onAbort = (): void => {
    if (!running.exited) stop(running, undefined);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  const polling = input.abort === undefined ? undefined : pollStop(running, input.abort);
  const hanging = input.hang === undefined ? undefined : pollHang(running, input.hang.checkMs);
  try {
    const code = await ending(running);
    await running.killer;
    if (running.failure !== undefined) return await Promise.reject(running.failure);
    const output = { code: code ?? 1, stdout: running.stdout, stderr: running.stderr };
    if (!running.signalled) onClean(output);
    return output;
  } finally {
    running.closed = true;
    if (running.child.pid !== undefined) host.groups.remove(running.child.pid);
    signal.removeEventListener('abort', onAbort);
    await polling;
    await hanging;
  }
}
