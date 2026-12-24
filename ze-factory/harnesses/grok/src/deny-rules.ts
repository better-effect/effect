import path from 'node:path';
import { foldersOf, readOnlyOf } from '@better-effect/zf-harness-contract';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';

export const GROK_DENY = '--deny';
const PLAIN_START: Readonly<RegExp> = Object.freeze(/^[\w.]{2}/u);

function topOf(folder: string, inside: string): string | undefined {
  const relative = path.relative(folder, inside);
  return relative.startsWith('..') || path.isAbsolute(relative)
    ? undefined
    : relative.split(path.sep)[0];
}

function entriesOf(folder: string, writable: readonly string[]): readonly string[] {
  const tops = new Set(writable.flatMap((each) => topOf(folder, each) ?? []));
  const [top] = tops;
  if (top === undefined) return [folder];
  if (tops.size > 1 || !PLAIN_START.test(top)) return [];
  const others = [`[!${top.slice(0, 1)}]*`, `${top.slice(0, 1)}[!${top.slice(1, 2)}]*`].map(
    (name) => path.join(folder, name),
  );
  return [...others, ...entriesOf(path.join(folder, top), writable)];
}

export function grokDenyWords(place: HarnessPlace): readonly string[] {
  if (place.textReply !== true || !place.confine) return [];
  return readOnlyOf(place)
    .flatMap((folder) => entriesOf(folder, foldersOf(place)))
    .flatMap((entry) => [GROK_DENY, `Edit(${entry})`, GROK_DENY, `Edit(${entry}/**)`]);
}
