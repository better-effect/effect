export const TICKS_PREFIX = 'proc:';

const START_TICKS_FIELD = 22;
const FIRST_FIELD_AFTER_NAME = 3;
const DIGITS: Readonly<RegExp> = Object.freeze(/^\d+$/u);
const BOOT_ID: Readonly<RegExp> = Object.freeze(/^[0-9a-f-]+$/iu);

export function pidOf(text: string | undefined): number | undefined {
  const pid = Number.parseInt(text?.trim() ?? '', 10);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : undefined;
}

export function startOfText(text: string | undefined): string | undefined {
  const words = text?.trim().split(/\s+/u) ?? [];
  const start = words.slice(1).join(' ');
  return start === '' ? undefined : start;
}

export function lockTextOf(pid: number, start: string | undefined): string {
  return start === undefined ? String(pid) : `${String(pid)} ${start}`;
}

export function ticksOfStat(stat: string): string | undefined {
  const close = stat.lastIndexOf(')');
  if (close < 0) return undefined;
  const fields = stat
    .slice(close + 1)
    .trim()
    .split(/\s+/u);
  const ticks = fields[START_TICKS_FIELD - FIRST_FIELD_AFTER_NAME];
  return ticks !== undefined && DIGITS.test(ticks) ? ticks : undefined;
}

export function ticksStartOf(stat: string, boot: string | undefined): string | undefined {
  const ticks = ticksOfStat(stat);
  if (ticks === undefined) return undefined;
  const mark = boot?.trim() ?? '';
  return BOOT_ID.test(mark) ? `${TICKS_PREFIX}${ticks}:${mark}` : `${TICKS_PREFIX}${ticks}`;
}

export function sameStart(recorded: string, now: string | undefined): boolean {
  if (now === undefined) return true;
  if (recorded.startsWith(TICKS_PREFIX) !== now.startsWith(TICKS_PREFIX)) return true;
  return now === recorded;
}

export function sameProcess(
  text: string | undefined,
  startOf: (pid: number) => string | undefined,
): boolean {
  const pid = pidOf(text);
  if (pid === undefined) return false;
  const recorded = startOfText(text);
  if (recorded === undefined) return true;
  return sameStart(recorded, startOf(pid));
}
