import { isArray, isRecord } from '@better-effect/kernel/guards';
import {
  AHEAD_AGE_MIN,
  AHEAD_DISK_MIN,
  AHEAD_EVERY_MIN,
  AHEAD_STATE_NAMES,
  DEFAULT_PREPARE_AHEAD,
} from '@better-effect/zf-model';
import type { AheadState, PrepareAheadConfig } from '@better-effect/zf-model';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'prepareAhead';

function statesIn(source: Record<string, unknown>): readonly AheadState[] | undefined {
  if (!Object.hasOwn(source, 'states')) return DEFAULT_PREPARE_AHEAD.states;
  const found = source['states'];
  if (!isArray(found) || found.length === 0) return undefined;
  const states = AHEAD_STATE_NAMES.filter((name) => found.includes(name));
  const whole = states.length === found.length && new Set(found).size === found.length;
  return whole ? states : undefined;
}

function sectionOf(source: Record<string, unknown>, problems: string[]): PrepareAheadConfig {
  const whole = (
    key: 'count' | 'everySeconds' | 'maxAgeMinutes' | 'minFreeGb',
    min: number,
  ): number => {
    const found = wholeIn(source, key, DEFAULT_PREPARE_AHEAD[key], min);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_PREPARE_AHEAD[key];
  };
  const states = statesIn(source);
  if (states === undefined) problems.push(`${KEY}.states`);
  return {
    count: whole('count', 0),
    states: states ?? DEFAULT_PREPARE_AHEAD.states,
    everySeconds: whole('everySeconds', AHEAD_EVERY_MIN),
    maxAgeMinutes: whole('maxAgeMinutes', AHEAD_AGE_MIN),
    minFreeGb: whole('minFreeGb', AHEAD_DISK_MIN),
  };
}

export function prepareAheadIn(
  root: unknown,
  problems: string[],
): { readonly prepareAhead?: PrepareAheadConfig } {
  if (!isRecord(root) || !Object.hasOwn(root, KEY)) return {};
  const section = root[KEY];
  if (!isRecord(section)) {
    problems.push(KEY);
    return {};
  }
  return { prepareAhead: sectionOf(section, problems) };
}
