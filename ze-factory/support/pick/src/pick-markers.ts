import type { Comment } from './model.ts';

const ROUND_PATTERN: Readonly<RegExp> = Object.freeze(/^ROUND: (\d+)/mu);
const WORD_PATTERN: Readonly<RegExp> = Object.freeze(
  /^(PLAN READY|RED READY|GREEN READY|MERGE WITHDRAWN|CLAIM|RELEASED)\b/u,
);
const VERDICT_PREFIX = 'VERDICT:';
const APPROVED_WORD = 'APPROVED';
export interface Marker {
  readonly word: string;
  readonly approved: boolean;
  readonly createdAt: string;
  readonly editedAt: string;
  readonly fields: ReadonlyMap<string, string>;
  readonly round: number | undefined;
}

function validTime(time: string | undefined): time is string {
  return time !== undefined && !Number.isNaN(Date.parse(time));
}

function editedAtOf(comment: Comment): string {
  return validTime(comment.updatedAt) ? comment.updatedAt : comment.createdAt;
}

function wordOf(firstLine: string): string {
  return firstLine.startsWith(VERDICT_PREFIX)
    ? 'VERDICT'
    : (WORD_PATTERN.exec(firstLine)?.[1] ?? '');
}

function approvedOf(firstLine: string): boolean {
  return (
    firstLine.startsWith(VERDICT_PREFIX) &&
    firstLine.slice(VERDICT_PREFIX.length).trim().startsWith(APPROVED_WORD)
  );
}

function fieldsOfLine(text: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const found of text.matchAll(/(\w[\w-]*)=(\S+)/gu)) {
    fields.set(found[1] ?? '', found[2] ?? '');
  }
  return fields;
}

export function markerOf(comment: Comment): Marker {
  const base = { createdAt: comment.createdAt, editedAt: editedAtOf(comment) };
  if (!comment.trusted) {
    return { ...base, word: '', approved: false, fields: new Map(), round: undefined };
  }
  const firstLine = comment.body.split('\n', 1)[0] ?? '';
  const round = ROUND_PATTERN.exec(comment.body)?.[1];
  const word = wordOf(firstLine);
  const head = word === 'VERDICT' ? comment.body.split('\n', 3).join('\n') : firstLine;
  return {
    ...base,
    word,
    approved: approvedOf(firstLine),
    fields: fieldsOfLine(head),
    round: round === undefined ? undefined : Number(round),
  };
}

export function newest(
  markers: readonly Marker[],
  word: string,
  state?: string,
): Marker | undefined {
  let last: Marker | undefined;
  for (const marker of markers) {
    if (marker.word !== word) continue;
    if (state !== undefined && marker.fields.get('stage') !== state) continue;
    if (last === undefined || marker.createdAt >= last.createdAt) last = marker;
  }
  return last;
}
