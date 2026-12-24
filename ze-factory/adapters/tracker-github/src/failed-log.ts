import { stripVTControlCharacters } from 'node:util';

export const FAILED_LOG_FLOOR = 60;
export const GROUP_LINES_MAX = 80;
export const GROUP_LINES_MIN = 10;
export const END_LINES = 15;

const FAILED_GROUP: Readonly<RegExp> = Object.freeze(/^##\[group\]❌\s*(?:> )?(?:nx run )?(.+)$/u);
const GROUP_END = '##[endgroup]';
const STAMP: Readonly<RegExp> = Object.freeze(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/u);
const NOISE = 'warning: ';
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

function textOf(row: string): string {
  const [, , ...rest] = row.split('\t');
  const text = rest.length === 0 ? row : rest.join('\t');
  return stripVTControlCharacters(text.replace(STAMP, '').replaceAll(CARET, ESCAPE)).trimEnd();
}

function groupsOf(lines: readonly string[]): readonly Group[] {
  const groups: Group[] = [];
  let open: { readonly task: string; readonly lines: string[] } | undefined;
  for (const line of lines) {
    const task = FAILED_GROUP.exec(line)?.[1];
    if (task !== undefined) {
      open = { task, lines: [] };
      groups.push(open);
    } else if (line.startsWith(GROUP_END)) {
      open = undefined;
    } else if (open !== undefined && line !== '' && !line.startsWith(NOISE)) {
      open.lines.push(line);
    }
  }
  return groups;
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

interface Part {
  readonly job: string;
  readonly rows: readonly string[];
  readonly lines: readonly string[];
  readonly groups: readonly Group[];
}

function partOf(job: string, rows: readonly string[]): Part {
  const lines = rows.map(textOf);
  return { job, rows, lines, groups: groupsOf(lines) };
}

function groupLimitOf(parts: readonly Part[], limit: number): number {
  const count = parts.reduce((sum, part) => sum + part.groups.length, 0);
  const taken = parts.reduce(
    (sum, part) => sum + (part.groups.length === 0 ? FAILED_LOG_FLOOR : END_LINES) + 2,
    0,
  );
  const share = Math.floor((limit - taken) / Math.max(count, 1)) - 2;
  return Math.min(GROUP_LINES_MAX, Math.max(GROUP_LINES_MIN, share));
}

function groupedLog(parts: readonly Part[], limit: number): string {
  const each = groupLimitOf(parts, limit);
  return parts
    .flatMap(({ job, lines, groups }) => {
      const shown = lines.filter((line) => line !== '');
      if (groups.length === 0) return [`== ${job} ==`, ...shown.slice(-FAILED_LOG_FLOOR)];
      return [
        `== ${job} ==`,
        ...groups.flatMap((group) => [
          `-- failed task ${group.task} --`,
          ...shownOf(group.lines, each),
        ]),
        '-- the last lines of the job --',
        ...shown.slice(-END_LINES),
      ];
    })
    .join('\n');
}

export function failedLogOf(log: string, limit: number): string {
  const lines = log.split('\n');
  const parts = [...jobsOf(lines)].map(([job, rows]) => partOf(job === '' ? 'log' : job, rows));
  if (parts.some((part) => part.groups.length > 0)) return groupedLog(parts, limit);
  if (parts.length <= 1) return lines.slice(-limit).join('\n');
  const share = Math.max(FAILED_LOG_FLOOR, Math.floor(limit / parts.length));
  return parts.flatMap(({ job, rows }) => [`== ${job} ==`, ...rows.slice(-share)]).join('\n');
}
