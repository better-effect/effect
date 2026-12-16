import { execFileSync } from 'node:child_process';
import { readlinkSync } from 'node:fs';
import { basename } from 'node:path';
import { platform } from 'node:process';
import { airlockSync, notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { WorkerReportError } from '../errors.ts';
import type { HarnessProcess } from '../model.ts';

export const HARNESS_COMMANDS: readonly string[] = Object.freeze([
  'claude',
  'codex',
  'opencode',
  'grok',
]);

function failureOf(thrown: unknown): WorkerReportError {
  return new WorkerReportError({ message: errorMessage(thrown), cause: thrown });
}

export interface ListedProcess {
  readonly pid: number;
  readonly harness: string;
}

export function parseProcessList(text: string): readonly ListedProcess[] {
  return text.split('\n').flatMap((line) => {
    const [pid = '', command = ''] = line.trim().split(/\s+/u);
    const harness = basename(command);
    return HARNESS_COMMANDS.includes(harness) ? [{ pid: Number(pid), harness }] : [];
  });
}

function directoryOf(pid: number): string {
  if (platform === 'linux') return readlinkSync(`/proc/${String(pid)}/cwd`);
  const lines = execFileSync('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).split('\n');
  return lines.find((line) => line.startsWith('n'))?.slice(1) ?? '';
}

function directoryOrBlank(pid: number): string {
  const read = airlockSync(() => directoryOf(pid), failureOf);
  return read.kind === 'ok' ? read.value : '';
}

export function harnessProcesses(): SyncResult<readonly HarnessProcess[], WorkerReportError> {
  return airlockSync(
    () =>
      parseProcessList(
        execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', stdio: 'pipe' }),
      ).map((listed) => ({ ...listed, directory: directoryOrBlank(listed.pid) })),
    failureOf,
  );
}

export const parseCwdList: (text: string) => ReadonlyMap<number, string> = notImplemented;
