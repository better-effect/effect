import { firstLineOf } from '@better-effect/zf-model';
import { markerKeyOfLine } from './marker-keys.ts';
import type { TrackerComment } from '@better-effect/zf-model';
import type { MarkerKey } from './marker-keys.ts';

export type NewestKey = MarkerKey | 'other';

const RUN_LINE = Object.freeze(/^(?:CLAIM|RELEASED|TRACE) /u);
const ASKS_A_PERSON: readonly NewestKey[] = Object.freeze([
  'question',
  'needs-a-person',
  'models-disagree',
  'ready-for-owner-merge',
]);
export function newestKeyOf(comments: readonly TrackerComment[]): NewestKey | undefined {
  return comments
    .filter((comment) => comment.trusted)
    .toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .flatMap(({ body }): readonly NewestKey[] => {
      const line = firstLineOf(body);
      if (RUN_LINE.test(line)) return [];
      const key = markerKeyOfLine(line);
      if (key === undefined) return [];
      return [key === 'never' ? 'other' : key];
    })
    .at(-1);
}

export function asksAPerson(newest: NewestKey | undefined): boolean {
  return newest !== undefined && ASKS_A_PERSON.includes(newest);
}
