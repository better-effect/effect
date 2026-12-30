import { stripVTControlCharacters } from 'node:util';

export const FAILED_LOG_FLOOR = 60;
export const GROUP_LINES_MIN = 10;
export const END_LINES = 15;
export const TASKS_PER_LINE = 8;
export const NO_OUTPUT_NOTE = '(output cut)';

const FAILED_GROUP: Readonly<RegExp> = Object.freeze(/^##\[group\]❌\s*(?:> )?(?:nx run )?(.+)$/u);
const GROUP = '##[group]';
const GROUP_END = '##[endgroup]';
const STAMP: Readonly<RegExp> = Object.freeze(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/u);
const END_TITLE = '-- the last lines of the job --';
const NOISE = 'warning: ';
const FRAME_LINES = 2;
const ESCAPE = '\u001B';
const CARET = '^[';

interface Group {
  readonly task: string;
  readonly lines: readonly string[];
}

function jobsOf(lines: readonly string[]): ReadonlyMap<string, readonly string[]> {
  const jobs = new Map<string, string[]>();
  let current = '';
  for (const line of lines) {
    const tab = line.indexOf('\t');
    if (tab > 0) current = line.slice(0, tab);
    const rows = jobs.get(current) ?? [];
    rows.push(line);
    jobs.set(current, rows);
  }
  return new Map(
    [...jobs].filter(([job, rows]) => job !== '' || rows.some((row) => row.trim() !== '')),
  );
}

export function logLineOf(row: string): string {
  const [, , ...rest] = row.split('\t');
  const text = rest.length === 0 ? row : rest.join('\t');
  return stripVTControlCharacters(text.replace(STAMP, '').replaceAll(CARET, ESCAPE)).trimEnd();
}

interface Split {
  readonly groups: readonly Group[];
  readonly rest: readonly string[];
}

function depthAfter(line: string, depth: number): number {
  if (line.startsWith(GROUP)) return depth + 1;
  return line.startsWith(GROUP_END) ? depth - 1 : depth;
}

function splitOf(lines: readonly string[]): Split {
  const groups: Group[] = [];
  const rest: string[] = [];
  let open: { readonly task: string; readonly lines: string[] } | undefined;
  let depth = 0;
  for (const line of lines) {
    const task = open === undefined ? FAILED_GROUP.exec(line)?.[1] : undefined;
    if (task !== undefined) {
      open = { task, lines: [] };
      groups.push(open);
      depth = 1;
    } else if (open === undefined) {
      rest.push(line);
    } else {
      depth = depthAfter(line, depth);
      if (depth === 0) open = undefined;
      else if (line !== '' && !line.startsWith(NOISE)) open.lines.push(line);
    }
  }
  return { groups, rest: rest.filter((line) => line !== '') };
}

function shownOf(lines: readonly string[], limit: number): readonly string[] {
  const left = lines.length - limit;
  if (left <= 0) return lines;
  const head = Math.ceil(limit / 2);
  return [
    ...lines.slice(0, head),
    `[cut: ${String(left)} lines]`,
    ...lines.slice(lines.length - (limit - head)),
  ];
}

interface Part extends Split {
  readonly job: string;
  readonly rows: readonly string[];
}

function partOf(job: string, rows: readonly string[]): Part {
  return { job, rows, ...splitOf(rows.map(logLineOf)) };
}

function smallestOf(group: Group): number {
  return Math.min(group.lines.length, GROUP_LINES_MIN);
}

function groupLimitsOf(groups: readonly Group[], room: number): ReadonlyMap<Group, number> {
  const kept: Group[] = [];
  let used = 0;
  for (const group of groups) {
    const cost = smallestOf(group) + FRAME_LINES;
    if (used + cost > room) continue;
    used += cost;
    kept.push(group);
  }
  const limits = new Map<Group, number>();
  let left = room - kept.length * FRAME_LINES;
  for (const group of kept.toSorted((one, two) => one.lines.length - two.lines.length)) {
    const share = Math.floor(left / (kept.length - limits.size));
    const given = Math.min(group.lines.length, share);
    limits.set(group, given);
    left -= given;
  }
  return limits;
}

function tailOf(part: Part, share: number): readonly string[] {
  const wanted = part.groups.length === 0 ? FAILED_LOG_FLOOR : END_LINES;
  const count = Math.max(0, Math.min(wanted, share));
  const lines = part.rest.slice(Math.max(0, part.rest.length - count));
  return part.groups.length === 0 || lines.length === 0 ? lines : [END_TITLE, ...lines];
}

function taskListOf(part: Part, limits: ReadonlyMap<Group, number>): readonly string[] {
  const names = part.groups.map((group) =>
    limits.has(group) ? group.task : `${group.task} ${NO_OUTPUT_NOTE}`,
  );
  const rows = Math.ceil(names.length / TASKS_PER_LINE);
  return Array.from({ length: rows }, (_, row) => {
    const some = names.slice(row * TASKS_PER_LINE, (row + 1) * TASKS_PER_LINE);
    return `failed tasks of ${part.job}: ${some.join(', ')}`;
  });
}

function groupedLog(parts: readonly Part[], limit: number): string {
  const share = Math.floor(limit / 2 / parts.length) - FRAME_LINES;
  const tails = new Map(parts.map((part) => [part, tailOf(part, share)]));
  const taken = parts.reduce(
    (sum, part) =>
      sum + Math.ceil(part.groups.length / TASKS_PER_LINE) + 1 + (tails.get(part)?.length ?? 0),
    0,
  );
  const limits = groupLimitsOf(
    parts.flatMap((part) => part.groups),
    limit - taken,
  );
  const lines = [
    ...parts.flatMap((part) => taskListOf(part, limits)),
    ...parts.flatMap((part) => [
      `== ${part.job} ==`,
      ...part.groups.flatMap((group) => {
        const each = limits.get(group);
        return each === undefined
          ? []
          : [`-- failed task ${group.task} --`, ...shownOf(group.lines, each)];
      }),
      ...(tails.get(part) ?? []),
    ]),
  ];
  return lines.length <= limit
    ? lines.join('\n')
    : [...lines.slice(0, limit - 1), `[cut: ${String(lines.length - limit + 1)} lines]`].join('\n');
}

export function failedLogOf(log: string, limit: number): string {
  const lines = log.split('\n');
  const parts = [...jobsOf(lines)].map(([job, rows]) => partOf(job === '' ? 'log' : job, rows));
  if (parts.some((part) => part.groups.length > 0)) return groupedLog(parts, limit);
  if (parts.length <= 1) return lines.slice(-limit).join('\n');
  const share = Math.max(FAILED_LOG_FLOOR, Math.floor(limit / parts.length));
  return parts.flatMap(({ job, rows }) => [`== ${job} ==`, ...rows.slice(-share)]).join('\n');
}
