import { ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { unreachable } from '@better-effect/core';
import { DEFAULT_CLOCK, fakeClock, run as runOp, settleSync } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { ExecOutput } from '@better-effect/zf-ports';

const POLL_MS = 20;
const WAIT_MS = 30_000;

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
