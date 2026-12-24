export const FAILED_LOG_FLOOR = 60;
const FAILED_TASK_FLOOR = 20;
const TASK_HEAD_LINES = 3;
const GROUP = '##[group]';
const GROUP_END = '##[endgroup]';
const FAILED_GROUP = `${GROUP}❌`;

interface Block {
  readonly from: number;
  readonly to: number;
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

function endOf(rows: readonly string[], from: number): number {
  let depth = 0;
  for (let at = from; at < rows.length; at += 1) {
    const row = rows[at] ?? '';
    if (row.includes(GROUP)) depth += 1;
    if (row.includes(GROUP_END)) depth -= 1;
    if (depth === 0) return at + 1;
  }
  return rows.length;
}

function failedBlocks(rows: readonly string[]): readonly Block[] {
  const blocks: Block[] = [];
  let at = 0;
  while (at < rows.length) {
    if (rows[at]?.includes(FAILED_GROUP) === true) {
      const to = endOf(rows, at);
      blocks.push({ from: at, to });
      at = to;
    } else {
      at += 1;
    }
  }
  return blocks;
}

function leftOut(count: number): string {
  return `[${String(count)} lines left out]`;
}

function cutBlock(rows: readonly string[], limit: number): readonly string[] {
  if (rows.length <= limit) return rows;
  const last = limit - TASK_HEAD_LINES - 1;
  const left = rows.length - TASK_HEAD_LINES - last;
  return [...rows.slice(0, TASK_HEAD_LINES), leftOut(left), ...rows.slice(-last)];
}

interface Parts {
  readonly kept: readonly string[];
  readonly start: number;
}

function partsOf(rows: readonly string[], blocks: readonly Block[], limit: number): Parts {
  const each = Math.max(FAILED_TASK_FLOOR, Math.floor(limit / 2 / blocks.length));
  const kept = blocks.flatMap((block) => cutBlock(rows.slice(block.from, block.to), each));
  const room = Math.max(FAILED_TASK_FLOOR, limit - kept.length - 1);
  return { kept, start: Math.max(blocks.at(-1)?.to ?? 0, rows.length - room) };
}

function excerptOf(rows: readonly string[], limit: number): readonly string[] {
  if (rows.length <= limit) return rows;
  const all = failedBlocks(rows);
  let early = all.filter((block) => block.from < rows.length - limit);
  if (early.length === 0) return rows.slice(-limit);
  let parts = partsOf(rows, early, limit);
  for (;;) {
    const { start } = parts;
    const more = all.filter((block) => block.from < start);
    if (more.length === early.length) break;
    early = more;
    parts = partsOf(rows, early, limit);
  }
  const { kept, start } = parts;
  const left = start - early.reduce((sum, block) => sum + block.to - block.from, 0);
  return [...kept, ...(left > 0 ? [leftOut(left)] : []), ...rows.slice(start)];
}

export function failedLogOf(log: string, limit: number): string {
  const lines = log.split('\n');
  const jobs = jobsOf(lines);
  if (jobs.size <= 1) return excerptOf(lines, limit).join('\n');
  const share = Math.max(FAILED_LOG_FLOOR, Math.floor(limit / jobs.size));
  return [...jobs]
    .flatMap(([job, rows]) => [`== ${job === '' ? 'log' : job} ==`, ...excerptOf(rows, share)])
    .join('\n');
}
