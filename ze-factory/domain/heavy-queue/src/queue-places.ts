import type { HeavyKind } from '@better-effect/zf-ports';
import { isBefore, rankOf } from './queue-state.ts';
import type { HeavyJob, HeavyRequest, QueueState } from './queue-state.ts';

export interface QueuePlace {
  readonly slot: string;
  readonly issue: number;
  readonly kind: HeavyKind;
  readonly label: string;
  readonly since: number;
  readonly passed: number;
  readonly leftAt: number;
}
interface Ranked {
  readonly rank: number;
  readonly place: QueuePlace;
}

type Asked = Pick<HeavyRequest, 'slot' | 'issue' | 'kind' | 'label' | 'background'>;

export interface PlaceBook {
  readonly restore: (places: readonly QueuePlace[], now: number) => number;
  readonly take: (asked: Asked, now: number) => Ranked | undefined;
  readonly left: (now: number) => readonly Ranked[];
}

export function placeBook(keepMs: number): PlaceBook {
  let kept: readonly Ranked[] = [];
  const left = (now: number): readonly Ranked[] => {
    kept = kept.filter(({ place }) => now - place.leftAt < keepMs);
    return kept;
  };
  return {
    left,
    restore: (places, now) => {
      kept = places.map((place, at) => ({
        rank: at - places.length,
        place: { ...place, leftAt: Math.min(place.leftAt, now) },
      }));
      return left(now).length;
    },
    take: (asked, now) => {
      if (asked.background === true) return undefined;
      const own = left(now).filter(
        ({ place }) =>
          place.slot === asked.slot && place.issue === asked.issue && place.kind === asked.kind,
      );
      const same = own.find(({ place }) => place.label === asked.label);
      if (same === undefined) return own[0];
      kept = kept.filter((each) => each !== same);
      return same;
    },
  };
}

export function placesOf(
  state: QueueState,
  now: number,
  isLost: (kind: HeavyKind) => boolean,
  left: readonly Ranked[] = [],
): readonly QueuePlace[] {
  const own = (job: HeavyJob): boolean => job.background !== true;
  const ranked = (job: HeavyJob): Ranked => {
    const { slot, issue, kind, label, passed } = job;
    const since = job.since ?? job.queuedAt;
    return { rank: rankOf(job), place: { slot, issue, kind, label, passed, since, leftAt: now } };
  };
  const running = state.running
    .filter((job) => own(job) && (job.endsWithRunner === true || isLost(job.kind)))
    .toSorted((a, b) => (isBefore(a, b) ? -1 : 1));
  const waiting = [...left, ...state.waiting.filter(own).map(ranked)];
  return [...running.map(ranked), ...waiting.toSorted((a, b) => a.rank - b.rank)].map(
    ({ place }) => place,
  );
}
