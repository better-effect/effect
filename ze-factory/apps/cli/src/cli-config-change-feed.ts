import { isBoolean, propertyOf } from '@better-effect/kernel/guards';
import { DEFAULT_CHANGE_FEED } from '@better-effect/zf-model';
import type { ChangeFeedConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'changeFeed';
const EVERY_MIN = 5;

export function changeFeedIn(
  root: unknown,
  problems: string[],
): { readonly changeFeed?: ChangeFeedConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (key: 'everySeconds' | 'maxAgeSeconds', min: number): number => {
    const found = wholeIn(section, key, DEFAULT_CHANGE_FEED[key], min);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_CHANGE_FEED[key];
  };
  const enabled = Object.hasOwn(section, 'enabled')
    ? propertyOf(section, 'enabled', isBoolean)
    : DEFAULT_CHANGE_FEED.enabled;
  if (enabled === undefined) problems.push(`${KEY}.enabled`);
  return {
    changeFeed: {
      enabled: enabled ?? DEFAULT_CHANGE_FEED.enabled,
      everySeconds: whole('everySeconds', EVERY_MIN),
      maxAgeSeconds: whole('maxAgeSeconds', 0),
    },
  };
}
