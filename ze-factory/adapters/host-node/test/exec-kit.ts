import { ChildProcess, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { unreachable } from '@better-effect/core';
import { DEFAULT_CLOCK, fakeClock, run as runOp, settleSync } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { ExecOutput } from '@better-effect/zf-ports';
import { endLiveExecGroups } from '../src/exec-of.ts';

const POLL_MS = 20;
const WAIT_MS = 30_000;
const PID_FILE = '.pid';
const LOOKUP_MS = 5000;

export function fakeChild(): ChildProcess {
  return Object.assign(new ChildProcess(), {
    pid: 4242,
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  });
}

export async function until(condition: () => boolean, limit = WAIT_MS): Promise<boolean> {
  for (let waited = 0; waited < limit; waited += POLL_MS) {
    if (condition()) return true;
    await DEFAULT_CLOCK.sleep(POLL_MS);
  }
  return condition();
}

export function isAlive(pid: number): boolean {
  return settleSync(() => process.kill(pid, 0)).kind === 'ok';
}

export function fileHolds(file: string): boolean {
  return existsSync(file) && readFileSync(file, 'utf8') !== '';
}

export function pidIn(file: string): number {
  const pid = Number(readFileSync(file, 'utf8').trim());
  return pid > 0 ? pid : unreachable(`no pid in ${file}`);
}

export function pidFileIn(folder: string, name: string): string {
  return path.join(folder, `${name}${PID_FILE}`);
}

function markerOf(folder: string): string {
  const digest = createHash('sha256').update(folder).digest('hex');
  return `0.${String(Number.parseInt(digest.slice(0, 12), 16)).padStart(15, '0')}`;
}

export function longSleep(folder: string): readonly [string, string, string] {
  return ['sleep', '600', markerOf(folder)];
}

function commandOf(pid: number): string {
  const listed = settleSync(() =>
    execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], {
      encoding: 'utf8',
      timeout: LOOKUP_MS,
      killSignal: 'SIGKILL',
    }),
  );
  return listed.kind === 'ok' ? listed.value : '';
}

export interface LeftoverHost {
  readonly commandOf: (pid: number) => string;
  readonly kill: (pid: number) => void;
}

const REAL_HOST: LeftoverHost = {
  commandOf: (pid) => (isAlive(pid) ? commandOf(pid) : ''),
  kill: (pid) => {
    settleSync(() => process.kill(pid, 'SIGKILL'));
  },
};

function recordedPids(folder: string): readonly number[] {
  return readdirSync(folder)
    .filter((name) => name.endsWith(PID_FILE))
    .map((name) => readFileSync(path.join(folder, name), 'utf8').trim())
    .filter((text) => /^[1-9]\d*$/u.test(text))
    .map(Number)
    .filter((pid) => pid > 1 && pid !== process.pid && pid !== process.ppid);
}

export function endLeftovers(folder: string, host: LeftoverHost = REAL_HOST): void {
  endLiveExecGroups();
  for (const pid of recordedPids(folder)) {
    const command = host.commandOf(pid);
    if (command.includes(folder) || command.includes(markerOf(folder))) host.kill(pid);
  }
}

export function failureOf(result: Result<ExecOutput, ExecError>): ExecError {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

export function valueOf(result: Result<ExecOutput, ExecError>): ExecOutput {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

export async function runToLimit(
  command: Op<ExecOutput, ExecError>,
  limit: number,
  ready: () => boolean,
  patience = WAIT_MS,
): Promise<Result<ExecOutput, ExecError>> {
  const clock = fakeClock();
  const running = runOp(command, {}, { clock });
  const isReady = await until(ready, patience);
  await clock.advance(limit);
  const result = await running;
  return isReady ? result : unreachable('the command never became ready for its limit');
}
