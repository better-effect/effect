import path from 'node:path';
import type { ProcessEntry } from './process-tree.ts';

export type CpuTimeOf = (entry: ProcessEntry) => string | undefined;

export interface StatSource {
  readonly root: string;
  readonly read: (file: string) => string | undefined;
}

const NAME_END = ')';
const USER_TICKS = 11;
const SYSTEM_TICKS = 12;

export function ticksOf(stat: string | undefined): string | undefined {
  const nameEnd = stat?.lastIndexOf(NAME_END) ?? -1;
  if (stat === undefined || nameEnd < 0) return undefined;
  const fields = stat
    .slice(nameEnd + 1)
    .trim()
    .split(/\s+/u);
  const user = Number(fields[USER_TICKS]);
  const system = Number(fields[SYSTEM_TICKS]);
  return Number.isSafeInteger(user) && Number.isSafeInteger(system)
    ? String(user + system)
    : undefined;
}

export function cpuTimeFor(platform: string, source: StatSource): CpuTimeOf {
  if (platform !== 'linux') return (entry) => entry.time;
  return (entry) => ticksOf(source.read(path.join(source.root, String(entry.pid), 'stat')));
}
