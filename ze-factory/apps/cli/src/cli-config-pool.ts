import { isBoolean } from '@better-effect/kernel/guards';
import {
  DEFAULT_ROOM_POOL,
  POOL_AGE_MIN,
  POOL_DISK_MIN,
  POOL_EVERY_MIN,
} from '@better-effect/zf-model';
import type { RoomPoolConfig, RoomPoolSetting } from '@better-effect/zf-model';
import { boundIn } from './cli-config-machine-load.ts';
import { sectionRecordIn } from './cli-config-section.ts';
import { poolSizeIn, wholeIn } from './cli-config-tuning.ts';

const KEY = 'roomPool';

const FULL_PERCENT = 100;

type Bounds = Pick<RoomPoolConfig, 'loadPerCore' | 'maxSize' | 'minFreeMemoryPercent' | 'parallel'>;
type Switches = Pick<RoomPoolConfig, 'clone' | 'cloneOnAsk' | 'mendFirst'>;
type Extras = Bounds & Switches;

const SWITCHES: readonly (keyof Switches)[] = Object.freeze(['mendFirst', 'clone', 'cloneOnAsk']);

function switchesIn(section: Record<string, unknown>, problems: string[]): Switches {
  const found: Partial<Record<keyof Switches, boolean>> = {};
  for (const key of SWITCHES.filter((each) => Object.hasOwn(section, each))) {
    const value = section[key];
    if (isBoolean(value)) found[key] = value;
    else problems.push(`${KEY}.${key}`);
  }
  return found;
}

function boundsIn(section: Record<string, unknown>, problems: string[]): Bounds {
  const found: readonly (readonly [keyof Bounds, number | undefined])[] = [
    ['parallel', wholeIn(section, 'parallel', 1, 1)],
    ['maxSize', wholeIn(section, 'maxSize', 0, 0)],
    ['loadPerCore', boundIn(section, 'loadPerCore')],
    ['minFreeMemoryPercent', boundIn(section, 'minFreeMemoryPercent', FULL_PERCENT)],
  ];
  const named = found.filter(([key]) => Object.hasOwn(section, key));
  for (const [key, value] of named) if (value === undefined) problems.push(`${KEY}.${key}`);
  return Object.fromEntries(named.filter(([, value]) => value !== undefined));
}

export function roomPoolIn(
  root: unknown,
  problems: string[],
): { readonly roomPool?: RoomPoolSetting } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (
    key: Exclude<keyof RoomPoolSetting, keyof Extras | 'size'>,
    min: number,
  ): number => {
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
      ...boundsIn(section, problems),
      ...switchesIn(section, problems),
    },
  };
}
