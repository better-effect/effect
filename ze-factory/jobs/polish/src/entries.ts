import { parseMarker } from '@better-effect/zf-process-rules';
import type { TrackerComment } from '@better-effect/zf-model';

export type EntryKind = 'guess' | 'search' | 'stop';

export interface PathEntry {
  readonly page: string | undefined;
  readonly kind: EntryKind;
  readonly missing: string;
  readonly issue: number;
  readonly comment: number;
  readonly at: string;
}

const ENTRY: Readonly<RegExp> = Object.freeze(/^(guess|search|stop) in (.+?): (.+)$/u);
const PAGE: Readonly<RegExp> = Object.freeze(/^[\w./-]{1,200}$/u);
const ORDER_OF_ROUND: Readonly<RegExp> = Object.freeze(/^work-order-\d+\.md$/u);
const AFTER_ENTRIES = 'self-check:';

export function pageOf(name: string, folder: string): string | undefined {
  const page = name.startsWith(`${folder}/`) ? name.slice(folder.length + 1) : name;
  if (ORDER_OF_ROUND.test(page)) return 'work-order.md';
  return PAGE.test(page) && !page.split('/').includes('..') ? page : undefined;
}

const isKind = (word: string): word is EntryKind =>
  word === 'guess' || word === 'search' || word === 'stop';

export function entriesOf(
  comment: TrackerComment,
  issue: number,
  folder: string,
): readonly PathEntry[] {
  if (parseMarker(comment)?.kind !== 'trace') return [];
  const lines = comment.body.split(/\r?\n/u);
  const end = lines.findIndex((line) => line.startsWith(AFTER_ENTRIES));
  return lines.slice(1, end === -1 ? undefined : end).flatMap((line): readonly PathEntry[] => {
    const [, kind = '', name = '', missing = ''] = ENTRY.exec(line) ?? [];
    if (!isKind(kind)) return [];
    const at = comment.createdAt;
    return [{ page: pageOf(name, folder), kind, missing, issue, comment: comment.id, at }];
  });
}
