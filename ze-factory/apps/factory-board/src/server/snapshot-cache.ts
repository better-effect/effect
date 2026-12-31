import { ok, run } from '@better-effect/kernel';

export interface SnapshotTimes {
  readonly now: () => number;
  readonly keepMs: number;
  readonly failedMs: number;
}

export function snapshotCache<T>(
  load: () => Promise<T | undefined>,
  times: SnapshotTimes,
): () => Promise<T | undefined> {
  let source: Promise<T | undefined> | undefined;
  let until = 0;
  return async () => {
    if (source === undefined || times.now() >= until) {
      source = load();
      until = times.now() + times.keepMs;
    }
    const current = source;
    const shorten = (): void => {
      if (source === current) until = Math.min(until, times.now() + times.failedMs);
    };
    const outcome = await run(async () => ok(await current));
    if (outcome.kind !== 'ok' || outcome.value === undefined) shorten();
    return current;
  };
}
