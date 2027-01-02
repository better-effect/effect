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

export function readyBufferIn(
  root: unknown,
  problems: string[],
): { readonly readyBuffer?: ReadyBufferConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (key: keyof ReadyBufferConfig, min: number): number => {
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
    },
  };
}
