import path from 'node:path';
import { foldersOf, readOnlyOf } from '@better-effect/zf-harness-contract';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';

export const GROK_DENY = '--deny';
const PLAIN_START: Readonly<RegExp> = Object.freeze(/^[\w.]{2}/u);
const PLAIN_NAME: Readonly<RegExp> = Object.freeze(/^[\w.@-]+$/u);
const WHOLE_NAME_MOST = 16;
const DOT_NAMES: ReadonlySet<string> = new Set(['', '.', '..']);

function topOf(folder: string, inside: string): string | undefined {
  const relative = path.relative(folder, inside);
  return relative.startsWith('..') || path.isAbsolute(relative)
    ? undefined
    : relative.split(path.sep)[0];
}

function othersThan(top: string): readonly string[] {
  const whole = PLAIN_NAME.test(top) && top.length <= WHOLE_NAME_MOST;
  const starts = Array.from({ length: whole ? top.length : 2 }, (_, at) => at).flatMap((at) => {
    const start = top.slice(0, at);
    const longer = `${start}[!${top.slice(at, at + 1)}]*`;
    return DOT_NAMES.has(start) ? [longer] : [start, longer];
  });
  return whole ? [...starts, `${top}?*`] : starts;
}

function entriesOf(folder: string, writable: readonly string[]): readonly string[] {
  const tops = new Set(writable.flatMap((each) => topOf(folder, each) ?? []));
  const [top] = tops;
  if (top === undefined) return [folder];
  if (tops.size > 1 || !PLAIN_START.test(top)) return [];
  const others = othersThan(top).map((name) => path.join(folder, name));
  return [...others, ...entriesOf(path.join(folder, top), writable)];
}

export function grokDenyWords(place: HarnessPlace): readonly string[] {
  if (place.textReply !== true || !place.confine) return [];
  return readOnlyOf(place)
    .flatMap((folder) => entriesOf(folder, foldersOf(place)))
    .flatMap((entry) => [GROK_DENY, `Edit(${entry})`, GROK_DENY, `Edit(${entry}/**)`]);
}
