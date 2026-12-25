import type { Result } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';

export interface Entry<A> {
  readonly item: number;
  readonly at: number;
  readonly read: Promise<Result<A, TrackerError>>;
}

export interface Shelf<A> {
  readonly fresh: (key: string, now: number, maxAgeMs: number) => Entry<A> | undefined;
  readonly keep: (key: string, entry: Entry<A>) => void;
  readonly forget: (key: string, entry: Entry<A>) => void;
  readonly dropItem: (item: number) => void;
  readonly clear: () => void;
  readonly size: () => number;
}

export type Clearable = Pick<Shelf<unknown>, 'dropItem' | 'clear' | 'size'>;

export function shelfOf<A>(): Shelf<A> {
  const kept = new Map<string, Entry<A>>();
  return {
    fresh: (key, now, maxAgeMs) => {
      const found = kept.get(key);
      return found !== undefined && now - found.at < maxAgeMs ? found : undefined;
    },
    keep: (key, entry) => {
      kept.set(key, entry);
    },
    forget: (key, entry) => {
      if (kept.get(key) === entry) kept.delete(key);
    },
    dropItem: (item) => {
      for (const [key, entry] of kept) {
        if (entry.item === item) kept.delete(key);
      }
    },
    clear: () => {
      kept.clear();
    },
    size: () => kept.size,
  };
}

export type Drop = number | 'all';

export const READ_KEYS: readonly string[] = Object.freeze([
  'issue',
  'comments',
  'dependencies',
  'pull',
  'pullComments',
  'pullLabels',
]);

export const PASS_KEYS: readonly string[] = Object.freeze([
  'login',
  'canWrite',
  'newestQuestion',
  'bodyHistory',
  'sweepLog',
  'search',
  'issuesCreatedBy',
  'claimRefs',
  'openPullOf',
  'endedPullOf',
  'unresolvedThreads',
  'reviewDecision',
  'failedLog',
  'reviewThreads',
  'queueState',
  'groupRuns',
]);

export const PACING_KEYS: readonly string[] = Object.freeze([
  'may',
  'first',
  'shared',
  'held',
  'heldAt',
  'budget',
  'laneReport',
  'heldItems',
  'ghRead',
  'pausedUntil',
  'pauseUntil',
  'ciRuns',
]);

const COMMENT_KEYS: readonly string[] = Object.freeze(['editComment', 'deleteComment']);
const REF_KEYS: readonly string[] = Object.freeze(['createRef', 'deleteRef']);
const REF_ITEM: Readonly<RegExp> = Object.freeze(/-(\d+)$/u);

function refItem(ref: unknown): Drop {
  const found = typeof ref === 'string' ? REF_ITEM.exec(ref)?.[1] : undefined;
  return found === undefined ? 'all' : Number(found);
}

export function dropOf(
  key: string,
  args: readonly unknown[],
  itemOfComment: (id: number) => number | undefined,
): Drop {
  const [first] = args;
  if (COMMENT_KEYS.includes(key)) {
    return typeof first === 'number' ? (itemOfComment(first) ?? 'all') : 'all';
  }
  if (REF_KEYS.includes(key)) return refItem(first);
  return typeof first === 'number' && Number.isInteger(first) ? first : 'all';
}
