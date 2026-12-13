import type { Comment } from './model.ts';

export interface Marker {
  readonly word: string;
  readonly createdAt: string;
  readonly fields: ReadonlyMap<string, string>;
  readonly round: number | undefined;
  readonly approved: boolean;
}

export const ROUND_PATTERN: Readonly<RegExp> = Object.freeze(/^ROUND: (\d+)/mu);
export const WORD_PATTERN: Readonly<RegExp> = Object.freeze(
  /^(PLAN READY|RED READY|GREEN READY|CLAIM|RELEASED)\b/u,
);
export const VERDICT_PREFIX = 'VERDICT:';
export const APPROVED_LINE = 'VERDICT: APPROVED';
export const AUTHOR_MARKERS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['plan-review', ['PLAN READY', 'planner']],
  ['red-review', ['RED READY', 'worker']],
  ['code-review', ['GREEN READY', 'worker']],
  ['merge', ['GREEN READY', 'worker']],
]);

function fieldsOf(line: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const found of line.matchAll(/(\w[\w-]*)=(\S+)/gu)) {
    fields.set(found[1] ?? '', found[2] ?? '');
  }
  return fields;
}

export function markerOf(comment: Comment): Marker {
  const lines = comment.body.split('\n');
  const firstLine = lines[0] ?? '';
  const isVerdict = firstLine.startsWith(VERDICT_PREFIX);
  const word = isVerdict ? 'VERDICT' : (WORD_PATTERN.exec(firstLine)?.[1] ?? '');
  const fieldLine = isVerdict
    ? (lines.find((line) => line.startsWith('stage=')) ?? firstLine)
    : firstLine;
  const round = ROUND_PATTERN.exec(comment.body)?.[1];
  return {
    word,
    createdAt: comment.createdAt,
    fields: fieldsOf(fieldLine),
    round: round === undefined ? undefined : Number(round),
    approved: firstLine.startsWith(APPROVED_LINE),
  };
}

export function newest(
  markers: readonly Marker[],
  word: string,
  stage?: string,
): Marker | undefined {
  let last: Marker | undefined;
  for (const marker of markers) {
    if (marker.word !== word) continue;
    if (stage !== undefined && marker.fields.get('stage') !== stage) continue;
    if (last === undefined || marker.createdAt >= last.createdAt) last = marker;
  }
  return last;
}

export function sameWorker(id: string | undefined, worker: { readonly id: string }): boolean {
  return id !== undefined && (id === worker.id || id.endsWith(`/${worker.id}`));
}
