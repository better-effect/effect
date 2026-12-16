import { execFileSync } from 'node:child_process';
import { readlinkSync } from 'node:fs';
import { platform } from 'node:process';
import { airlockSync, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { WorkerReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';
import { parseProcessList } from '../process-list.ts';
import type { HarnessProcess } from '../model.ts';

function processDirectory(pid: number): SyncResult<string, WorkerReportError> {
  return airlockSync(() => {
    if (platform === 'linux') return readlinkSync(`/proc/${String(pid)}/cwd`);
    const lines = execFileSync('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).split('\n');
    return lines.find((line) => line.startsWith('n'))?.slice(1) ?? '';
  }, failureOf);
}

export function harnessProcesses(): SyncResult<readonly HarnessProcess[], WorkerReportError> {
  const listed = airlockSync(
    () => execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', stdio: 'pipe' }),
    failureOf,
  );
  if (listed.kind !== 'ok') return listed;
  return ok(
    parseProcessList(listed.value).map((process) => {
      const directory = processDirectory(process.pid);
      return { ...process, directory: directory.kind === 'ok' ? directory.value : '' };
    }),
  );
}
