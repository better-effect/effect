import { err, ok } from '@better-effect/kernel';
import { SetupError } from './errors.ts';
import { linesOf } from './setup-files.ts';
import type { Answer, SetupSystem } from './target.ts';

const EXTRAS_NAME = 'agent-director extras off';
export const EXTRAS_START = `# >>> ${EXTRAS_NAME}`;
export const EXTRAS_END = `# <<< ${EXTRAS_NAME}`;

const MARKER: Readonly<RegExp> = Object.freeze(
  /^# (>>>|<<<) ((?:agent-director|better-effect) .*?)(?: \([^)]*\))?\s*$/su,
);
const TABLE_HEAD: Readonly<RegExp> = Object.freeze(/^\s*\[/u);
const EXTRAS_TABLE: Readonly<RegExp> = Object.freeze(/^\s*\[+\s*(?:skills|plugins)\s*[\].]/u);

interface Marker {
  readonly opens: boolean;
  readonly name: string;
}
export interface BlockSplit {
  readonly inside: readonly string[];
  readonly outside: readonly string[];
}

function markerOf(line: string): Marker | undefined {
  const [, side, name] = MARKER.exec(line) ?? [];
  return name === undefined ? undefined : { opens: side === '>>>', name };
}

export function hasBlockStart(text: string, name: string): boolean {
  return linesOf(text).some((line) => {
    const marker = markerOf(line);
    return marker?.opens === true && marker.name === name;
  });
}

export function splitBlock(
  text: string,
  name: string,
  ownTable: (line: string) => boolean,
): BlockSplit {
  const inside: string[] = [];
  const outside: string[] = [];
  let mine = false;
  let inBlock = false;
  for (const line of linesOf(text)) {
    const marker = markerOf(line);
    if (marker?.name === name) {
      inBlock = marker.opens;
      mine = marker.opens;
      continue;
    }
    if (inBlock && TABLE_HEAD.test(line)) mine = ownTable(line);
    (mine ? inside : outside).push(line);
  }
  return { inside, outside };
}

export function markerProblem(text: string): string | undefined {
  let open: string | undefined;
  for (const line of linesOf(text)) {
    const marker = markerOf(line);
    if (marker === undefined) continue;
    if (marker.opens ? open !== undefined : open !== marker.name) {
      return `the marker "${line}" has no partner`;
    }
    open = marker.opens ? marker.name : undefined;
  }
  return open === undefined ? undefined : `the block "${open}" has no closing marker`;
}

export function readMarked(system: SetupSystem, file: string): Answer<string> {
  const state = system.fileState(file);
  if (state.kind !== 'ok') return state;
  if (state.value === 'missing') return ok('');
  const refused = (why: string): Answer<string> =>
    err(new SetupError({ message: `${file} is left as it is: ${why}`, code: 1 }));
  if (state.value !== 'file') return refused('it is no file');
  const read = system.readText(file);
  if (read.kind !== 'ok') return read;
  const problem = markerProblem(read.value);
  return problem === undefined ? read : refused(`${problem}. Correct the marker lines`);
}

export function isExtrasTable(line: string): boolean {
  return EXTRAS_TABLE.test(line);
}

export function withoutExtras(text: string): string {
  return splitBlock(text, EXTRAS_NAME, isExtrasTable).outside.join('\n').trimEnd();
}

export function extrasOf(text: string): string {
  return extrasBlock(splitBlock(text, EXTRAS_NAME, isExtrasTable).inside);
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
