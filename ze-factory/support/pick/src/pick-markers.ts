import type { Comment } from './model.ts';
import { pickFieldsOf } from './decide-rule.ts';
import type { PickFields } from './decide-rule.ts';

const ROUND_PATTERN: Readonly<RegExp> = Object.freeze(/^ROUND: (\d+)/mu);
const WORD_PATTERN: Readonly<RegExp> = Object.freeze(
  /^(PLAN READY|VERIFIED(?= sha=)|DISPUTE ACCEPTED|RED READY|GREEN READY|MERGE WITHDRAWN|CLAIM|RELEASED|PICK)\b/u,
);
const PLAN_WORD = 'PLAN READY';
const VERDICT_PREFIX = 'VERDICT:';
const APPROVED_WORD = 'APPROVED';
const STAGE_LINE: Readonly<RegExp> = Object.freeze(/^stage=(\S+)/mu);
const STAGE_OF_AUTHOR: ReadonlyMap<string, string> = new Map([
  [PLAN_WORD, 'plan-review'],
  ['RED READY', 'red-review'],
  ['GREEN READY', 'code-review'],
]);
export interface Marker {
  readonly word: string;
  readonly approved: boolean;
  readonly createdAt: string;
  readonly editedAt: string;
  readonly stage: string | undefined;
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
  if (firstLine.startsWith(VERDICT_PREFIX)) return 'VERDICT';
  const word = WORD_PATTERN.exec(firstLine)?.[1] ?? '';
  return word === 'VERIFIED' ? PLAN_WORD : word;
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
    return {
      ...base,
      word: '',
      approved: false,
      stage: undefined,
      fields: new Map(),
      round: undefined,
    };
  }
  const firstLine = comment.body.split('\n', 1)[0] ?? '';
  const round = ROUND_PATTERN.exec(comment.body)?.[1];
  const word = wordOf(firstLine);
  const head = word === 'VERDICT' ? comment.body.split('\n', 3).join('\n') : firstLine;
  const fields = pickFieldsOf(firstLine) ?? fieldsOfLine(head);
  return {
    ...base,
    word,
    approved: approvedOf(firstLine),
    stage: STAGE_LINE.exec(comment.body)?.[1] ?? fields.get('stage'),
    fields,
    round: round === undefined ? undefined : Number(round),
  };
}

function stageBefore(verdict: Marker, before: readonly Marker[]): string | undefined {
  if (verdict.word !== 'VERDICT' || verdict.stage !== undefined) return verdict.stage;
  const author = before.findLast((marker) => STAGE_OF_AUTHOR.has(marker.word));
  return author === undefined ? undefined : STAGE_OF_AUTHOR.get(author.word);
}

export function markersOf(comments: readonly Comment[]): readonly Marker[] {
  const ordered = comments.toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
  const found: Marker[] = [];
  for (const comment of ordered) {
    const marker = markerOf(comment);
    if (marker.word !== '') {
      const verified = comment.trusted && comment.body.startsWith('VERIFIED sha=');
      const claim = verified
        ? found.findLast((item) => item.word === 'CLAIM' && item.stage === 'plan')
        : undefined;
      const fields =
        claim?.fields.get('worker') === undefined
          ? marker.fields
          : new Map<string, string>([
              ...marker.fields,
              ['planner', claim.fields.get('worker') ?? ''],
            ]);
      found.push({ ...marker, fields, stage: stageBefore(marker, found) });
    }
  }
  return found;
}

export function pickMarkersOf(markers: readonly Marker[]): readonly PickFields[] {
  return markers.filter((marker) => marker.word === 'PICK').map((marker) => marker.fields);
}

export function newest(
  markers: readonly Marker[],
  word: string,
  state?: string,
): Marker | undefined {
  let last: Marker | undefined;
  for (const marker of markers) {
    if (marker.word !== word) continue;
    if (state !== undefined && marker.stage !== state) continue;
    if (last === undefined || marker.createdAt >= last.createdAt) last = marker;
  }
  return last;
}
