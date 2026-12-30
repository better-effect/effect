export const SHARE_MS = 5000;

export type ScanAnswer =
  | { readonly kind: 'ok'; readonly stdout: string }
  | { readonly kind: 'failed'; readonly reason: string };

export interface ScanNeed {
  readonly since: number;
  readonly after: number;
}

export interface ScanShare {
  readonly answer: (
    need: ScanNeed,
    startedAt: number,
    start: () => Promise<ScanAnswer>,
  ) => Promise<ScanAnswer>;
}

interface Entry {
  readonly since: number;
  readonly startedAt: number;
  readonly done: Promise<ScanAnswer>;
}

export function needOf(
  now: number,
  since: number,
  endings: readonly (number | undefined)[],
): ScanNeed {
  const ended = endings.filter((at) => at !== undefined);
  return { since, after: Math.max(now - SHARE_MS, ...ended) };
}

export function scanShare(): ScanShare {
  let latest: Entry | undefined;
  return {
    answer: async (need, startedAt, start) => {
      if (latest !== undefined && latest.since <= need.since && latest.startedAt >= need.after) {
        return await latest.done;
      }
      const entry: Entry = { since: need.since, startedAt, done: start() };
      latest = entry;
      return await entry.done;
    },
  };
}
