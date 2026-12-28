export const QUEUE_MAX = 4096;
const SECOND_MS = 1000;

export interface SpanCounts {
  readonly made: number;
  readonly sent: number;
  readonly failed: number;
  readonly dropped: number;
  readonly queued: number;
}
export interface SpanBudget {
  readonly take: () => boolean;
  readonly done: (count: number, sent: boolean) => void;
  readonly counts: () => SpanCounts;
}
export interface BudgetLimits {
  readonly queueMax?: number;
  readonly perSecond: number;
  readonly tick: () => number;
}

export function spanBudget({ queueMax = QUEUE_MAX, perSecond, tick }: BudgetLimits): SpanBudget {
  let made = 0;
  let sent = 0;
  let failed = 0;
  let dropped = 0;
  let queued = 0;
  let since = Number.NEGATIVE_INFINITY;
  let inSecond = 0;
  return {
    take: () => {
      const now = tick();
      if (now - since >= SECOND_MS) {
        since = now;
        inSecond = 0;
      }
      if (queued >= queueMax || inSecond >= perSecond) {
        dropped += 1;
        return false;
      }
      inSecond += 1;
      made += 1;
      queued += 1;
      return true;
    },
    done: (count, ok) => {
      queued = Math.max(0, queued - count);
      if (ok) sent += count;
      else failed += count;
    },
    counts: () => ({ made, sent, failed, dropped, queued }),
  };
}
