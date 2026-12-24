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

export function sameProcess(
  text: string | undefined,
  startOf: (pid: number) => string | undefined,
): boolean {
  const pid = pidOf(text);
  if (pid === undefined) return false;
  const recorded = startOfText(text);
  if (recorded === undefined) return true;
  const now = startOf(pid);
  return now === undefined || now === recorded;
}
