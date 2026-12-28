import { isBoolean } from '@better-effect/kernel/guards';
import type { HeavyQueueConfig } from '@better-effect/zf-model';

type QueueLook = Pick<HeavyQueueConfig, 'sharedLook' | 'upkeepLane'>;

export function queueLookIn(section: Record<string, unknown>, problems: string[]): QueueLook {
  const { sharedLook, upkeepLane } = section;
  const isLookFine = sharedLook === undefined || isBoolean(sharedLook);
  const isLaneFine = upkeepLane === undefined || upkeepLane === 'short' || upkeepLane === 'prepare';
  if (!isLookFine) problems.push('heavyQueue.sharedLook');
  if (!isLaneFine) problems.push('heavyQueue.upkeepLane');
  return {
    ...(isLookFine && sharedLook !== undefined ? { sharedLook } : {}),
    ...(isLaneFine && upkeepLane !== undefined ? { upkeepLane } : {}),
  };
}
