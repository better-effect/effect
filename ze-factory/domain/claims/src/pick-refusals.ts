import type { PickTrace } from '@better-effect/tools-pick';

export interface PickRefusals {
  readonly trace: PickTrace;
  readonly counts: ReadonlyMap<string, number>;
}

export function pickRefusals(): PickRefusals {
  const counts = new Map<string, number>();
  return {
    counts,
    trace: {
      skip: (_issue, reason) => {
        counts.set(reason, (counts.get(reason) ?? 0) + 1);
      },
      conflict: () => undefined,
    },
  };
}
