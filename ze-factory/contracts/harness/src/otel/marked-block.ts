import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { SetupError } from './errors.ts';
import { linesOf } from './setup-files.ts';

export const EXTRAS_START = '# >>> agent-director extras off';
export const EXTRAS_END = '# <<< agent-director extras off';

const MARKER: Readonly<RegExp> = Object.freeze(
  /^# (>>>|<<<) ((?:agent-director|better-effect) .*?)(?: \([^)]*\))?\s*$/u,
);
const TABLE_HEAD: Readonly<RegExp> = Object.freeze(/^\s*\[/u);

export function markerProblem(text: string): string | undefined {
  let open: string | undefined;
  for (const line of linesOf(text)) {
    const [, side, name] = MARKER.exec(line) ?? [];
    if (name === undefined) continue;
    if (side === '>>>' ? open !== undefined : open !== name) {
      return `the marker "${line}" has no partner`;
    }
    open = side === '>>>' ? name : undefined;
  }
  return open === undefined ? undefined : `the block "${open}" has no closing marker`;
}

export function wholeMarkers(file: string, text: string): SyncResult<string, SetupError> {
  const problem = markerProblem(text);
  if (problem === undefined) return ok(text);
  const message = `${file} is left as it is: ${problem}. Correct the marker lines`;
  return err(new SetupError({ message, code: 1 }));
}

export function withoutExtras(text: string): string {
  const kept: string[] = [];
  let inBlock = false;
  for (const line of linesOf(text)) {
    if (line === EXTRAS_START) inBlock = true;
    if (!inBlock) kept.push(line);
    if (line === EXTRAS_END) inBlock = false;
  }
  return kept.join('\n').trimEnd();
}

export function extrasBlock(lines: readonly string[]): string {
  return lines.length === 0 ? '' : [EXTRAS_START, ...lines, EXTRAS_END].join('\n');
}

export function joinedParts(parts: readonly string[]): string {
  const kept = parts.filter((part) => part !== '');
  return kept.length === 0 ? '' : `${kept.join('\n\n')}\n`;
}

function scopedLines(text: string): readonly string[] {
  let table = '';
  return linesOf(text)
    .filter((line) => !line.startsWith('#'))
    .map((line) => {
      if (!TABLE_HEAD.test(line)) return `${table}\n${line}`;
      table = line.replace(/#.*$/u, '').replaceAll(/\s/gu, '');
      return table;
    });
}

export function holdsBlock(text: string, block: string): boolean {
  const lines = scopedLines(text);
  return scopedLines(block).every((line) => lines.includes(line));
}

export function notIsolated(dropped: number): string | undefined {
  return dropped === 0
    ? undefined
    : `the isolation is not complete: ${String(dropped)} listed items have a name or a path that is not safe to write, so they still load`;
}
