import type { CpuTimeOf } from './cpu-time.ts';

export interface ProcessEntry {
  readonly pid: number;
  readonly ppid: number;
  readonly pgid: number;
  readonly started: string;
  readonly time: string;
}

export const PS_COLUMNS = 'pid=,ppid=,pgid=,lstart=,time=';
const STARTED_FIELDS = 5;
const FIELDS = 3 + STARTED_FIELDS + 1;
const FIRST_USER_PID = 2;

function entryOf(line: string): ProcessEntry | undefined {
  const fields = line.trim().split(/\s+/u);
  if (fields.length !== FIELDS) return undefined;
  const [pid, ppid, pgid] = fields.slice(0, 3).map(Number);
  if (pid === undefined || ppid === undefined || pgid === undefined) return undefined;
  if (![pid, ppid, pgid].every(Number.isSafeInteger)) return undefined;
  return {
    pid,
    ppid,
    pgid,
    started: fields.slice(3, 3 + STARTED_FIELDS).join(' '),
    time: fields[3 + STARTED_FIELDS] ?? '',
  };
}

export function parseProcesses(text: string | undefined): readonly ProcessEntry[] {
  if (text === undefined) return [];
  return text
    .split('\n')
    .map(entryOf)
    .filter((entry): entry is ProcessEntry => entry !== undefined);
}

export function descendantsOf(
  all: readonly ProcessEntry[],
  leader: number,
): readonly ProcessEntry[] {
  const seen = new Set<number>([leader]);
  const found: ProcessEntry[] = [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const entry of all) {
      if (!seen.has(entry.pid) && seen.has(entry.ppid)) {
        seen.add(entry.pid);
        found.push(entry);
        grew = true;
      }
    }
  }
  return found;
}

export function treeOf(all: readonly ProcessEntry[], leader: number): readonly ProcessEntry[] {
  const members = new Map<number, ProcessEntry>();
  for (const entry of all) {
    if (entry.pgid === leader || entry.pid === leader) members.set(entry.pid, entry);
  }
  for (const entry of descendantsOf(all, leader)) members.set(entry.pid, entry);
  return [...members.values()];
}

export function treeSnapshot(
  text: string | undefined,
  leader: number,
  cpuTimeOf: CpuTimeOf = (entry) => entry.time,
): string | undefined {
  const members: string[] = [];
  for (const entry of treeOf(parseProcesses(text), leader)) {
    const time = cpuTimeOf(entry);
    if (time === undefined) return undefined;
    members.push(`${String(entry.pid)} ${entry.started} ${time}`);
  }
  return members.length === 0 ? undefined : members.toSorted().join('\n');
}

export function verifiedTargets(input: {
  readonly snapshot: readonly ProcessEntry[];
  readonly fresh: readonly ProcessEntry[];
  readonly ownPid: number;
}): readonly ProcessEntry[] {
  const { snapshot, fresh, ownPid } = input;
  const ownGroup = fresh.find((entry) => entry.pid === ownPid)?.pgid;
  const now = new Map(fresh.map((entry) => [entry.pid, entry]));
  return snapshot.flatMap((before) => {
    const after = now.get(before.pid);
    const allowed = before.pid >= FIRST_USER_PID && before.pid !== ownPid;
    if (after?.started !== before.started || !allowed) return [];
    return after.pgid === ownGroup ? [] : [after];
  });
}
