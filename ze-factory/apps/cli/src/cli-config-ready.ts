import { isBoolean } from '@better-effect/kernel/guards';
import {
  DEFAULT_READY_BUFFER,
  READY_AGE_MIN,
  READY_EVERY_MIN,
  READY_PARALLEL_MIN,
} from '@better-effect/zf-model';
import type { ReadyBufferConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'readyBuffer';
const KEEP_KEY = 'keepForRun';

function keepIn(
  section: Record<string, unknown>,
  problems: string[],
): Pick<ReadyBufferConfig, 'keepForRun'> {
  if (!Object.hasOwn(section, KEEP_KEY)) return {};
  const keepForRun = section[KEEP_KEY];
  if (isBoolean(keepForRun)) return { keepForRun };
  problems.push(`${KEY}.${KEEP_KEY}`);
  return {};
}

export function readyBufferIn(
  root: unknown,
  problems: string[],
): { readonly readyBuffer?: ReadyBufferConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (key: Exclude<keyof ReadyBufferConfig, 'keepForRun'>, min: number): number => {
    const found = wholeIn(section, key, DEFAULT_READY_BUFFER[key], min);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_READY_BUFFER[key];
  };
  return {
    readyBuffer: {
      size: whole('size', 0),
      parallel: whole('parallel', READY_PARALLEL_MIN),
      trees: whole('trees', 0),
      everySeconds: whole('everySeconds', READY_EVERY_MIN),
      maxAgeMinutes: whole('maxAgeMinutes', READY_AGE_MIN),
      ...keepIn(section, problems),
    },
  };
}
