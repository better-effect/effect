import { ok } from '@better-effect/kernel';
import type { LaneTaken, HeavyLanes } from '@better-effect/zf-ports';

export function memoryLanes(width: number): HeavyLanes {
  const held = new Set<number>();
  const takeLane = (): LaneTaken | undefined => {
    for (let lane = 0; lane < width; lane += 1) {
      if (!held.has(lane)) {
        held.add(lane);
        return {
          lane,
          release: () => async () => {
            held.delete(lane);
            return Promise.resolve(ok(undefined));
          },
          refresh: () => async () => Promise.resolve(ok(undefined)),
        };
      }
    }
    return undefined;
  };
  return { take: () => async () => Promise.resolve(ok(takeLane())) };
}
