import { err, ok } from '@better-effect/kernel';
import { SetupError } from './errors.ts';
import { fileIs, linesOf } from './setup-files.ts';
import type { Answer, SetupSystem } from './target.ts';
import { isOwned } from './toml-guard.ts';
import type { OwnedKeys } from './toml-guard.ts';

const EXTRAS_NAME = 'agent-director extras off';
export const EXTRAS_START = `# >>> ${EXTRAS_NAME}`;
export const EXTRAS_END = `# <<< ${EXTRAS_NAME}`;

const MARKER: Readonly<RegExp> = Object.freeze(
  /^# (>>>|<<<) ((?:agent-director|better-effect) .*?)(?: \([^)]*\))?\s*$/su,
);
const TABLE_HEAD: Readonly<RegExp> = Object.freeze(/^\s*\[/u);

interface Marker {
  readonly opens: boolean;
  readonly name: string;
}
export interface BlockSplit {
  readonly inside: readonly string[];
  readonly outside: readonly string[];
}

export function isTableHead(line: string): boolean {
  return TABLE_HEAD.test(line);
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

type OwnTable = (table: readonly string[]) => boolean;

export function splitBlock(text: string, name: string, ownTable: OwnTable): BlockSplit {
  const inside: string[] = [];
  const outside: string[] = [];
  let table: string[] = [];
  let inBlock = false;
  const flush = (): void => {
    if (table.length > 0) (ownTable(table) ? inside : outside).push(...table);
    table = [];
  };
  for (const line of linesOf(text)) {
    const marker = markerOf(line);
    if (marker?.name === name) {
      flush();
      inBlock = marker.opens;
    } else if (inBlock) {
      if (isTableHead(line)) flush();
      table.push(line);
    } else outside.push(line);
  }
  flush();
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
  if (fileIs(state, 'missing')) return ok('');
  const refused = (why: string): Answer<string> =>
    err(new SetupError({ message: `${file} is left as it is: ${why}`, code: 1 }));
  if (state.kind === 'ok' && state.value !== 'file') return refused('it is no file');
  const read = system.readText(file);
  if (state.kind !== 'ok' || read.kind !== 'ok') return refused('it cannot be read');
  const problem = markerProblem(read.value);
  return problem === undefined ? read : refused(`${problem}. Correct the marker lines`);
}

function extrasSplit(text: string, owned: OwnedKeys): BlockSplit {
  return splitBlock(text, EXTRAS_NAME, (table) => isOwned(table, owned));
}

export function withoutExtras(text: string, owned: OwnedKeys): string {
  return extrasSplit(text, owned).outside.join('\n').trimEnd();
}

export function extrasOf(text: string, owned: OwnedKeys): string {
  return extrasBlock(extrasSplit(text, owned).inside);
}

export function extrasBlock(lines: readonly string[]): string {
  return lines.length === 0 ? '' : [EXTRAS_START, ...lines, EXTRAS_END].join('\n');
}

export function joinedParts(parts: readonly string[]): string {
  const kept = parts.filter((part) => part !== '');
  return kept.length === 0 ? '' : `${kept.join('\n\n')}\n`;
}

export function notIsolated(dropped: number): string | undefined {
  return dropped === 0
    ? undefined
    : `the isolation is not complete: ${String(dropped)} listed items have a name or a path that is not safe to write, so they still load`;
}
