import { cutText, INPUT_FILE_LIMIT, sizeOf } from './input-bounds.ts';

export const LOG_LINE_MAX = 2000;
export const ITEM_BODY_CUT = 20_000;
export const LINKED_TEXT_MAX = 300;
export const FAILED_LOG_LINES = 1200;
export const LIST_NOTE =
  'A list file holds its list in `comments`, `reviews` or `checks`; `totalCount` is the number of items, and when `truncated` is true the bodies are cut or the middle items are missing.';

export interface Cut {
  readonly text: string;
  readonly truncated: boolean;
  readonly left: number;
}

export interface BoundedList {
  readonly value: Readonly<Record<string, unknown>>;
  readonly truncated: boolean;
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function cutTail(text: string, limit: number, where: string): Cut {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= limit) return { text, truncated: false, left: 0 };
  const left = bytes.length - limit;
  const kept = new TextDecoder().decode(bytes.slice(0, limit)).replace(/\uFFFD+$/u, '');
  return {
    text: `${kept}\n[cut: ${String(left)} more bytes; ${where}]\n`,
    truncated: true,
    left,
  };
}

export function logTail(text: string): string {
  const lines = text.split('\n');
  const tail =
    lines.length <= FAILED_LOG_LINES ? lines : lines.slice(lines.length - FAILED_LOG_LINES);
  return tail
    .map((line) => (line.length <= LOG_LINE_MAX ? line : `${line.slice(0, LOG_LINE_MAX)} [cut]`))
    .join('\n');
}

const RUNNER_COMMENT: Readonly<RegExp> = Object.freeze(/^(?:TRACE|CLAIM|RELEASED) /u);

export interface WorkComments<T> {
  readonly kept: readonly T[];
  readonly note: string;
}

export function workComments<T extends { readonly body: string; readonly trusted: boolean }>(
  comments: readonly T[],
): WorkComments<T> {
  const kept = comments.filter((item) => !(item.trusted && RUNNER_COMMENT.test(item.body)));
  const left = comments.length - kept.length;
  return {
    kept,
    note:
      left === 0
        ? ''
        : ` ${String(left)} comments of the runner (TRACE, CLAIM, RELEASED) are left out: they hold no work of the item.`,
  };
}

export function shortened<T extends { readonly body: string }>(item: T): T {
  return { ...item, body: cutText(item.body, ITEM_BODY_CUT) };
}

function listOf(
  key: string,
  totalCount: number,
  truncated: boolean,
  items: readonly unknown[],
): BoundedList {
  return { value: { totalCount, truncated, [key]: items }, truncated };
}

function nestedCost(key: string, item: unknown): number {
  return sizeOf({ [key]: [item] }) - sizeOf({ [key]: [] }) + 1;
}

function newestThatFit(items: readonly unknown[], key: string, room: number): readonly unknown[] {
  const [first, ...later] = items;
  if (first === undefined) return [];
  const kept: unknown[] = [];
  let used =
    sizeOf({ totalCount: items.length, truncated: true, [key]: [] }) + nestedCost(key, first);
  for (const item of later.toReversed()) {
    const size = nestedCost(key, item);
    if (used + size > room) break;
    kept.unshift(item);
    used += size;
  }
  return [first, ...kept];
}

export function cutJSONList<T>(
  key: string,
  items: readonly T[],
  shorten: (item: T) => T,
): BoundedList {
  const totalCount = items.length;
  const whole = listOf(key, totalCount, false, items);
  if (sizeOf(whole.value) <= INPUT_FILE_LIMIT) return whole;
  const bodies = items.map(shorten);
  const shorter = listOf(key, totalCount, true, bodies);
  if (sizeOf(shorter.value) <= INPUT_FILE_LIMIT) return shorter;
  return listOf(key, totalCount, true, newestThatFit(bodies, key, INPUT_FILE_LIMIT));
}

export function cutNote(left: number): string {
  return ` (cut: ${String(left)} bytes left out; see the last line of the file)`;
}
