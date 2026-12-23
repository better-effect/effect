export const FAILED_LOG_FLOOR = 60;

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

export function failedLogOf(log: string, limit: number): string {
  const lines = log.split('\n');
  const jobs = jobsOf(lines);
  if (jobs.size <= 1) return lines.slice(-limit).join('\n');
  const share = Math.max(FAILED_LOG_FLOOR, Math.floor(limit / jobs.size));
  return [...jobs]
    .flatMap(([job, rows]) => [`== ${job === '' ? 'log' : job} ==`, ...rows.slice(-share)])
    .join('\n');
}
