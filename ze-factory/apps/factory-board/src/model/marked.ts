import { firstLineOf, LEASE_MS, wordsOf } from '@better-effect/zf-model';
import {
  END_WORDS,
  JOB_LEASE_WORD,
  START_WORDS,
  holderOf,
  parseEndLine,
  parseJobLease,
  parseMarker,
  parseStartLine,
} from '@better-effect/zf-process-rules';
import { groupOf, newestFirst } from './order.ts';
import type { BoardComment, MarkedComment } from './types.ts';

const MARKER_WORDS: readonly string[] = Object.freeze(['CLAIM', 'RELEASED', 'TRACE']);

export function markerOf(comment: BoardComment): ReturnType<typeof parseMarker> {
  return parseMarker({
    id: comment.id,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    body: comment.body,
    trusted: true,
  });
}

export function markedComments(comments: readonly BoardComment[]): readonly MarkedComment[] {
  return comments.flatMap((comment) => {
    const marker = markerOf(comment);
    return marker === undefined ? [] : [{ comment, marker }];
  });
}

function refused(comment: BoardComment): boolean {
  const line = firstLineOf(comment.body);
  if (MARKER_WORDS.includes(wordsOf(line)[0] ?? '')) return markerOf(comment) === undefined;
  if (line.startsWith(`${START_WORDS} `)) return parseStartLine(comment.body) === undefined;
  if (line.startsWith(`${END_WORDS} `)) return parseEndLine(comment.body) === undefined;
  return line.startsWith(`${JOB_LEASE_WORD} `) && parseJobLease(comment.body) === undefined;
}

export function skippedComments(comments: readonly BoardComment[]): readonly BoardComment[] {
  return comments.filter(refused);
}

export function heldIssues(comments: readonly BoardComment[], now: number): readonly number[] {
  const groups = groupOf(markedComments(comments), (entry) => String(entry.comment.issue));
  return [...groups]
    .filter(
      ([, entries]) =>
        holderOf(
          entries.map((entry) => entry.marker),
          now,
          LEASE_MS,
        ) !== undefined,
    )
    .map(([issue]) => Number(issue))
    .toSorted((a, b) => a - b);
}

export function slotIssues(comments: readonly BoardComment[]): readonly number[] {
  const groups = groupOf(markedComments(comments), (entry) => entry.marker.worker);
  const items = [...groups.values()].flatMap((entries) => {
    const newest = newestFirst(entries, (entry) => entry.comment);
    return [newest.at(0), newest.find((entry) => entry.marker.kind === 'trace')];
  });
  return [...new Set(items.flatMap((entry) => entry?.comment.issue ?? []))].toSorted(
    (a, b) => a - b,
  );
}
