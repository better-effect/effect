const NANOS_PER_MILLI = 1_000_000;
const TIME_FIELD = '"(?:observedTimeUnixNano|timeUnixNano)"\\s*:\\s*"?(\\d+)';

export function isBefore(line: string, since: number): boolean {
  if (line.includes('event.timestamp')) return false;
  const limit = since * NANOS_PER_MILLI;
  let found = false;
  for (const match of line.matchAll(new RegExp(TIME_FIELD, 'gu'))) {
    found = true;
    if (Number(match[1] ?? '0') >= limit) return false;
  }
  return found;
}
