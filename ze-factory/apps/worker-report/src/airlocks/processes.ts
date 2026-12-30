import { readlinkSync } from 'node:fs';
import { platform } from 'node:process';
import { airlockSync, ok } from '@better-effect/kernel';
import type { Op, Result, SyncResult } from '@better-effect/kernel';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import type { WorkerReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';
import type { HarnessProcess } from '../model.ts';
import { parseCwdList, parseProcessList } from '../process-list.ts';
import { execAnswer } from './exec.ts';

function linuxDirectory(pid: number): SyncResult<string, WorkerReportError> {
  return airlockSync(() => readlinkSync(`/proc/${String(pid)}/cwd`), failureOf);
}

async function directoriesOf(
  pids: readonly number[],
): Promise<Result<ReadonlyMap<number, string>, never>> {
  if (pids.length === 0) return ok(new Map());
  if (platform === 'linux') {
    return ok(
      new Map(
        pids.map((pid) => {
          const read = linuxDirectory(pid);
          return [pid, read.kind === 'ok' ? read.value : ''];
        }),
      ),
    );
  }
  const answer = await execAnswer('lsof', ['-a', '-d', 'cwd', '-Fpn', '-p', pids.join(',')]);
  return answer.kind === 'ok' ? ok(parseCwdList(answer.value.stdout)) : answer;
}

export function harnessProcesses(
  entries: readonly HarnessTelemetry[],
): Op<readonly HarnessProcess[] | undefined> {
  return async () => {
    const listed = await execAnswer('ps', ['-axo', 'pid=,command=']);
    if (listed.kind !== 'ok') return listed;
    if (listed.value.failed) return ok(undefined);
    const processes = parseProcessList(listed.value.stdout, entries);
    const directories = await directoriesOf(processes.map((process) => process.pid));
    if (directories.kind !== 'ok') return directories;
    return ok(
      processes.map((process) => ({
        ...process,
        directory: directories.value.get(process.pid) ?? '',
      })),
    );
  };
}
