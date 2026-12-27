import type { Result } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';

export interface Entry<A> {
  readonly item: number;
  readonly at: number;
  readonly read: Promise<Result<A, TrackerError>>;
  readonly on?: readonly number[];
}

export interface Shelf<A> {
  readonly fresh: (key: string, now: number, maxAgeMs: number) => Entry<A> | undefined;
  readonly keep: (key: string, entry: Entry<A>) => void;
  readonly last: (key: string) => Entry<A> | undefined;
  readonly amend: (key: string, entry: Entry<A>, on: readonly number[]) => void;
  readonly retain: (stays: (entry: Entry<unknown>) => boolean) => void;
  readonly turn: (stays: (entry: Entry<unknown>) => boolean) => void;
  readonly forget: (key: string, entry: Entry<A>) => void;
  readonly dropItem: (item: number) => void;
  readonly clear: () => void;
  readonly size: () => number;
}

export type Clearable = Pick<Shelf<unknown>, 'dropItem' | 'clear' | 'turn' | 'retain' | 'size'>;

export function shelfOf<A>(): Shelf<A> {
  const kept = new Map<string, Entry<A>>();
  const past = new Map<string, Entry<A>>();
  const retain: Shelf<A>['retain'] = (stays) => {
    for (const map of [kept, past]) {
      for (const [key, entry] of map) {
        if (!stays(entry)) map.delete(key);
      }
    }
  };
  return {
    fresh: (key, now, maxAgeMs) => {
      const found = kept.get(key);
      return found !== undefined && now - found.at < maxAgeMs ? found : undefined;
    },
    last: (key) => kept.get(key) ?? past.get(key),
    keep: (key, entry) => {
      kept.set(key, entry);
    },
    amend: (key, entry, on) => {
      for (const map of [kept, past]) {
        if (map.get(key) === entry) map.set(key, { ...entry, on });
      }
    },
    turn: (stays) => {
      for (const [key, entry] of kept) past.set(key, entry);
      kept.clear();
      retain(stays);
    },
    retain,
    forget: (key, entry) => {
      for (const map of [kept, past]) {
        if (map.get(key) === entry) map.delete(key);
      }
    },
    dropItem: (item) => {
      for (const map of [kept, past]) {
        for (const [key, entry] of map) {
          if (entry.item === item || entry.on?.includes(item) === true) map.delete(key);
        }
      }
    },
    clear: () => {
      kept.clear();
      past.clear();
    },
    size: () => new Set([...kept.keys(), ...past.keys()]).size,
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
  'questionRefs',
  'refSha',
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
  'watched',
  'held',
  'heldAt',
  'budget',
  'laneReport',
  'heldItems',
  'ghRead',
  'pausedUntil',
  'pauseUntil',
  'ciRuns',
  'ciTexts',
  'changes',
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
