export const TRANSCRIPT_CAP = 20_000;
export const TRANSCRIPT_TAIL = 200;
const TAIL_WINDOW = 8;
const CHROME_MAX = 4;

export interface Capped {
  readonly lines: readonly string[];
  readonly cut: boolean;
}

export function linesOfText(text: string): readonly string[] {
  const lines = text.split('\n');
  while (lines.length > 0 && (lines.at(-1) ?? '').trim() === '') lines.pop();
  return lines;
}

export function capLines(lines: readonly string[], cap: number): Capped {
  return lines.length <= cap ? { lines, cut: false } : { lines: lines.slice(-cap), cut: true };
}

function isBlank(line: string): boolean {
  return line.trim() === '';
}

function matchesAt(lines: readonly string[], window: readonly string[], at: number): boolean {
  return window.every((line, index) => lines[at + index] === line);
}

function lastIndexOfWindow(lines: readonly string[], window: readonly string[]): number {
  if (window.every(isBlank)) return -1;
  for (let at = lines.length - window.length; at >= 0; at -= 1) {
    if (matchesAt(lines, window, at)) return at;
  }
  return -1;
}

interface Shift {
  readonly shift: number;
  readonly equal: number;
}

function scoreOf(previous: readonly string[], current: readonly string[], shift: number): Shift {
  const region = Math.min(current.length, previous.length - shift);
  let equal = 0;
  let filled = 0;
  for (let at = 0; at < region; at += 1) {
    const line = current[at] ?? '';
    if (isBlank(line)) continue;
    filled += 1;
    if (previous[shift + at] === line) equal += 1;
  }
  return { shift, equal: equal >= 1 && equal * 2 >= filled ? equal : 0 };
}

function bestShift(previous: readonly string[], current: readonly string[]): number | undefined {
  let best: Shift | undefined;
  for (let shift = 0; shift < previous.length; shift += 1) {
    const score = scoreOf(previous, current, shift);
    if (score.equal > 0 && (best === undefined || score.equal > best.equal)) best = score;
  }
  return best?.shift;
}

function commonSuffix(before: readonly string[], now: readonly string[]): number {
  let size = 0;
  while (
    size < before.length &&
    size < now.length &&
    before[before.length - 1 - size] === now[now.length - 1 - size]
  ) {
    size += 1;
  }
  return size;
}

function shapeOf(line: string): string {
  return line
    .replaceAll(/[^\p{L}\p{N}\s]+/gu, '')
    .replaceAll(/\d+[a-z]?/giu, '#')
    .replaceAll(/\s+/gu, ' ')
    .trim();
}

function alike(left: string, right: string): boolean {
  if (isBlank(left) || isBlank(right)) return isBlank(left) && isBlank(right);
  return shapeOf(left) === shapeOf(right);
}

function lastMatched(before: readonly string[], now: readonly string[], shift: number): number {
  const region = Math.min(now.length, before.length - shift);
  let last = -1;
  for (let at = region - 1; at >= 0 && last < 0; at -= 1) {
    const line = now[at] ?? '';
    if (!isBlank(line) && before[shift + at] === line) last = at;
  }
  while (last >= 0 && last + 1 < region && before[shift + last + 1] === now[last + 1]) last += 1;
  return last;
}

function chromeOf(rewritten: readonly string[], now: readonly string[], from: number): number {
  const size = rewritten.length;
  if (size === 0 || size > CHROME_MAX || now.length - size < from) return 0;
  const tail = now.slice(now.length - size);
  return rewritten.every((line, index) => alike(line, tail[index] ?? '')) ? size : 0;
}

export function newLinesOf(
  previous: readonly string[],
  current: readonly string[],
): readonly string[] {
  const whole = linesOfText(previous.join('\n'));
  const full = linesOfText(current.join('\n'));
  const fixed = commonSuffix(whole, full);
  const before = whole.slice(0, whole.length - fixed);
  const now = full.slice(0, full.length - fixed);
  if (now.length === 0) return [];
  if (before.length === 0) return now;
  const shift = bestShift(before, now);
  if (shift === undefined) return now;
  const from = lastMatched(before, now, shift) + 1;
  const chrome = chromeOf(before.slice(shift + from), now, from);
  return now.slice(from, now.length - chrome);
}

function holdsAll(final: readonly string[], kept: readonly string[]): boolean {
  let at = 0;
  for (const line of kept) {
    if (isBlank(line)) continue;
    while (at < final.length && final[at] !== line) at += 1;
    if (at === final.length) return false;
    at += 1;
  }
  return true;
}

export function mergeTranscript(
  saved: readonly string[],
  last: readonly string[],
): readonly string[] {
  const kept = linesOfText(saved.join('\n'));
  const final = linesOfText(last.join('\n'));
  if (kept.length === 0 || holdsAll(final, kept)) return final;
  const tail = kept.slice(-TAIL_WINDOW);
  const at = lastIndexOfWindow(final, tail);
  if (at >= 0) return [...kept, ...final.slice(at + tail.length)];
  return [...kept, ...newLinesOf(kept.slice(-TRANSCRIPT_TAIL), final)];
}
