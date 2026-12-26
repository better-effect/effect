import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { airlock, panic, settleSync } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import type { Op } from '@better-effect/kernel';
import type { ExecError, DeniedVariables, Environment } from '@better-effect/zf-model';
import { cpuTimeFor } from '../cpu-time.ts';
import type { StatSource } from '../cpu-time.ts';
import { failureOf } from '../exec-failures.ts';
import { environmentOf, tracedEnvironment } from '../exec-environment.ts';
import type { TraceParent } from '../exec-environment.ts';
import { liveGroups, runChild } from '../exec-run.ts';
import type { ExecHost, LiveGroups } from '../exec-run.ts';
import { PS_COLUMNS } from '../process-tree.ts';
import type { ProcessEntry } from '../process-tree.ts';
import { NO_DENIED } from '@better-effect/zf-model';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';

const PS_LIMIT_MS = 10_000;
const STAT_SOURCE: StatSource = Object.freeze({
  root: '/proc',
  read: (file: string) => {
    const read = settleSync(() => readFileSync(file, 'utf8'));
    return read.kind === 'ok' ? read.value : undefined;
  },
});

export const EXEC_GROUPS: LiveGroups = Object.freeze(liveGroups());

export const HOST: ExecHost = Object.freeze({
  ownPid: process.pid,
  groups: EXEC_GROUPS,
  pause: (ms: number) => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  },
  signalPid: (pid: number, signal: NodeJS.Signals | 0) => {
    const sent = settleSync(() => process.kill(pid, signal));
    if (sent.kind === 'ok') return 'sent';
    const code = errorCode(sent.defect);
    return code === 'ESRCH' || code === 'EPERM' ? 'gone' : panic(sent.defect);
  },
  spawn: (input: ExecInput, env: NodeJS.ProcessEnv) =>
    spawn(input.command, [...input.args], {
      cwd: input.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    }),
  processesOf: (limitMs = PS_LIMIT_MS) => {
    const listed = settleSync(() =>
      execFileSync('ps', ['-A', '-o', PS_COLUMNS], {
        encoding: 'utf8',
        timeout: Math.max(1, Math.min(limitMs, PS_LIMIT_MS)),
        killSignal: 'SIGKILL',
      }),
    );
    return listed.kind === 'ok' ? listed.value : undefined;
  },
  cpuTimeOf: (entry: ProcessEntry) => cpuTimeFor(process.platform, STAT_SOURCE)(entry),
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
  onClean?: (output: ExecOutput) => void,
  traceParent?: TraceParent,
): Op<ExecOutput, ExecError> {
  return airlock<ExecError>({
    classify: (thrown) => failureOf(input, thrown),
    retryOnError: false,
  })(async (signal) => {
    const output = await runChild(
      host,
      input,
      tracedEnvironment(environmentOf(base, input.env, denied), input, traceParent),
      grace,
      signal,
      onClean,
    );
    signal.throwIfAborted();
    return output;
  });
}
