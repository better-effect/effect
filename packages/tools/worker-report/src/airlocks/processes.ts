import { readlinkSync } from 'node:fs';
import { basename } from 'node:path';
import { platform } from 'node:process';
import { airlockSync } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { WorkerReportError } from '../errors.ts';
import type { HarnessProcess } from '../model.ts';
import { execAnswer } from './exec.ts';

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

export function parseCwdList(text: string): ReadonlyMap<number, string> {
  const found = new Map<number, string>();
  let pid = Number.NaN;
  for (const line of text.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    if (line.startsWith('n') && !Number.isNaN(pid)) found.set(pid, line.slice(1));
  }
  return found;
}

function linuxDirectory(pid: number): string {
  const read = airlockSync(() => readlinkSync(`/proc/${String(pid)}/cwd`), failureOf);
  return read.kind === 'ok' ? read.value : '';
}

async function directoriesOf(pids: readonly number[]): Promise<ReadonlyMap<number, string>> {
  if (pids.length === 0) return new Map();
  if (platform === 'linux') return new Map(pids.map((pid) => [pid, linuxDirectory(pid)]));
  const answer = await execAnswer('lsof', ['-a', '-d', 'cwd', '-Fpn', '-p', pids.join(',')]);
  return parseCwdList(answer.stdout);
}

export async function harnessProcesses(): Promise<readonly HarnessProcess[] | undefined> {
  const listed = await execAnswer('ps', ['-axo', 'pid=,command=']);
  if (listed.failed) return undefined;
  const processes = parseProcessList(listed.stdout);
  const directories = await directoriesOf(processes.map((process) => process.pid));
  return processes.map((process) => ({
    ...process,
    directory: directories.get(process.pid) ?? '',
  }));
}
