import {
  DEFAULT_ROOM_POOL,
  POOL_AGE_MIN,
  POOL_DISK_MIN,
  POOL_EVERY_MIN,
} from '@better-effect/zf-model';
import type { RoomPoolSetting } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { poolSizeIn, wholeIn } from './cli-config-tuning.ts';

const KEY = 'roomPool';

export function roomPoolIn(
  root: unknown,
  problems: string[],
): { readonly roomPool?: RoomPoolSetting } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (key: Exclude<keyof RoomPoolSetting, 'size'>, min: number): number => {
    const found = wholeIn(section, key, DEFAULT_ROOM_POOL[key], min);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_ROOM_POOL[key];
  };
  const size = poolSizeIn(section, 'size', DEFAULT_ROOM_POOL.size);
  if (size === undefined) problems.push(`${KEY}.size`);
  return {
    roomPool: {
      size: size ?? DEFAULT_ROOM_POOL.size,
      everySeconds: whole('everySeconds', POOL_EVERY_MIN),
      maxAgeMinutes: whole('maxAgeMinutes', POOL_AGE_MIN),
      minFreeGb: whole('minFreeGb', POOL_DISK_MIN),
    },
  };
}
