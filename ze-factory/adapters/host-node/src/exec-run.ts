import type { ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';
import { DEFAULT_CLOCK, settleSync } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import { NO_DENIED, withoutDenied } from '@better-effect/zf-model';
import type { DeniedVariables, Environment, ExecError } from '@better-effect/zf-model';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';
import type { CpuTimeOf } from './cpu-time.ts';
import {
  EXEC_OUTPUT_LIMIT,
  hangFailure,
  limitFailure,
  logFailure,
  stoppedFailure,
} from './exec-failures.ts';
import { endsInHang } from './hang-check.ts';
import { descendantsOf, parseProcesses, treeSnapshot, verifiedTargets } from './process-tree.ts';
import type { ProcessEntry } from './process-tree.ts';

export const EXEC_COLOR_OFF = 'FORCE_COLOR';
export const EXEC_COLOR_CLASH = 'NO_COLOR';
export const STOP_POLL_MS = 100;
export const PIPE_GRACE_MS = 500;
const PIPE_POLL_MS = 10;

export interface ExecHost {
  readonly spawn: (input: ExecInput, env: NodeJS.ProcessEnv) => ChildProcess;
  readonly append: (file: string, text: string) => void;
  readonly signalGroup: (pid: number, signal: NodeJS.Signals | 0) => 'sent' | 'gone';
  readonly signalPid: (pid: number, signal: NodeJS.Signals | 0) => 'sent' | 'gone';
  readonly processesOf: (limitMs?: number) => string | undefined;
  readonly cpuTimeOf?: CpuTimeOf;
  readonly ownPid: number;
  readonly groups: LiveGroups;
  readonly pause: (ms: number) => void;
  readonly pipeGrace?: number;
  readonly clock?: Clock;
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
  readonly unended: PromiseWithResolvers<null>;
  failure: ExecError | undefined;
  tree: readonly ProcessEntry[];
  signalled: boolean;
  closed: boolean;
  exited: boolean;
  ended: boolean;
  pipesClosed: boolean;
  logBroken: boolean;
  killAt: number;
  endAt: number;
  killer: Promise<unknown> | undefined;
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

function supervised(input: ExecInput): boolean {
  return input.gate !== undefined || input.heavy === true;
}

function clockOf(running: Running): Clock {
  return running.host.clock ?? DEFAULT_CLOCK;
}

function pipeGraceOf(running: Running): number {
  return running.host.pipeGrace ?? PIPE_GRACE_MS;
}

function timeOf(running: Running): number {
  const clock = clockOf(running);
  return clock.monotonic?.() ?? clock.now();
}

function startBound(running: Running): void {
  running.killAt = timeOf(running) + running.grace;
  running.endAt = running.killAt + pipeGraceOf(running);
}

function processesBefore(running: Running, end: number): readonly ProcessEntry[] {
  const left = Math.ceil(end - timeOf(running));
  return left > 0 ? parseProcesses(running.host.processesOf(left)) : [];
}

function groupGone(running: Running): boolean {
  const pid = running.child.pid;
  return pid === undefined || running.host.signalGroup(pid, 0) === 'gone';
}

function treeGone(running: Running): boolean {
  return running.tree.every((entry) => running.host.signalPid(entry.pid, 0) === 'gone');
}

function signalTree(running: Running, signal: NodeJS.Signals): void {
  const fresh = processesBefore(running, running.endAt);
  const targets = verifiedTargets({
    snapshot: running.tree,
    fresh,
    ownPid: running.host.ownPid,
  });
  for (const target of targets) running.host.signalPid(target.pid, signal);
}

async function killLater(running: Running): Promise<void> {
  while (timeOf(running) < running.killAt) {
    if (running.exited && groupGone(running) && treeGone(running)) return;
    await clockOf(running).sleep(Math.min(STOP_POLL_MS, running.killAt - timeOf(running)));
  }
  const pid = running.child.pid;
  if (pid !== undefined && !groupGone(running)) running.host.signalGroup(pid, 'SIGKILL');
  signalTree(running, 'SIGKILL');
}

async function killThenGiveUp(running: Running): Promise<null> {
  await killLater(running);
  while (timeOf(running) < running.endAt && !running.ended) {
    await clockOf(running).sleep(Math.min(PIPE_POLL_MS, running.endAt - timeOf(running)));
  }
  return null;
}

function stop(running: Running, failure: ExecError | undefined): void {
  running.failure ??= failure;
  if (running.killer !== undefined) return;
  startBound(running);
  const pid = running.child.pid;
  if (pid !== undefined && !running.exited) {
    const listed = processesBefore(running, running.killAt);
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
  const killer = killThenGiveUp(running);
  running.killer = killer;
  running.unended.resolve(killer);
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
  if (running.killer !== undefined) return;
  startBound(running);
  running.killer = killLater(running);
}

async function pipesDone(running: Running): Promise<void> {
  const limit = pipeGraceOf(running);
  const isOpen = (): boolean => !running.pipesClosed && !running.closed;
  for (let waited = 0; waited < limit && isOpen(); waited += PIPE_POLL_MS) {
    await clockOf(running).sleep(PIPE_POLL_MS);
  }
  if (!isOpen()) return;
  if (supervised(running.input)) endOrphans(running);
  running.child.stdout?.destroy();
  running.child.stderr?.destroy();
}

function isClosed(running: Running): boolean {
  return running.closed;
}

async function ending(running: Running): Promise<number | null> {
  const code = await exiting(running.child);
  running.exited = true;
  await pipesDone(running);
  running.ended = true;
  return code;
}

function ignoreError(): void {
  return undefined;
}

function freeOnExit(child: ChildProcess, groups: LiveGroups, pid: number): void {
  child.once('exit', () => {
    groups.remove(pid);
  });
}

function abandon(child: ChildProcess, groups: LiveGroups, pid: number): void {
  child.removeAllListeners();
  child.stdout?.removeAllListeners('data');
  child.stderr?.removeAllListeners('data');
  child.on('error', ignoreError);
  freeOnExit(child, groups, pid);
  child.unref();
}

function letGo(running: Running): void {
  const { child, host } = running;
  child.stdin?.destroy();
  child.stdout?.destroy();
  child.stderr?.destroy();
  if (child.pid === undefined) return;
  if (running.exited) host.groups.remove(child.pid);
  else abandon(child, host.groups, child.pid);
}

function begin(host: ExecHost, input: ExecInput, env: NodeJS.ProcessEnv, grace: number): Running {
  const child = host.spawn(input, env);
  const running: Running = {
    host,
    input,
    child,
    grace,
    unended: Promise.withResolvers<null>(),
    failure: undefined,
    tree: [],
    signalled: false,
    closed: false,
    exited: false,
    ended: false,
    pipesClosed: false,
    logBroken: false,
    killAt: 0,
    endAt: 0,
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
  child.stdin?.on('error', ignoreError);
  child.stdin?.end(input.stdin ?? '');
  return running;
}

async function pollStop(running: Running, flag: { readonly aborted: boolean }): Promise<void> {
  while (!isClosed(running)) {
    await clockOf(running).sleep(STOP_POLL_MS);
    if (isClosed(running)) return;
    if (flag.aborted) {
      if (!running.exited) stop(running, stoppedFailure(running.input));
      return;
    }
  }
}

function readTree(running: Running): string | undefined {
  const pid = running.child.pid;
  if (pid === undefined) return undefined;
  return treeSnapshot(running.host.processesOf(), pid, running.host.cpuTimeOf);
}

function isDone(running: Running): boolean {
  return running.closed || running.exited;
}

async function pollHang(running: Running, checkMs: number): Promise<void> {
  const hung = await endsInHang({
    checkMs,
    pollMs: STOP_POLL_MS,
    read: () => readTree(running),
    isDone: () => isDone(running),
    sleep: async (ms) => clockOf(running).sleep(ms),
  });
  if (hung) stop(running, hangFailure(running.input, checkMs));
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
  const ended = ending(running);
  try {
    const code = await Promise.race([ended, running.unended.promise]);
    await running.killer;
    if (running.failure !== undefined) return await Promise.reject(running.failure);
    const output = { code: code ?? 1, stdout: running.stdout, stderr: running.stderr };
    if (!running.signalled) onClean(output);
    return output;
  } finally {
    running.closed = true;
    letGo(running);
    if (running.exited) await ended;
    signal.removeEventListener('abort', onAbort);
    await polling;
    await hanging;
  }
}
