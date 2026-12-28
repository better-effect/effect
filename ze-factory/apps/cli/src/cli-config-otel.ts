import { isBoolean, isNumber, isString, propertyOf } from '@better-effect/kernel/guards';
import { DEFAULT_GAUGES, DEFAULT_OTEL, tracesURLOf } from '@better-effect/zf-model';
import type { GaugesConfig, OtelConfig } from '@better-effect/zf-model';
import { TELEMETRY_OLD_DAYS } from '@better-effect/zf-otel-setup';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'otel';
const SERVICE: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9-]{0,39}$/u);

function isWhole(value: number, min: number): boolean {
  return Number.isInteger(value) && value >= min;
}

export function otelIn(root: unknown, problems: string[]): { readonly otel?: OtelConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const kept = <T>(name: keyof OtelConfig, found: T | undefined, fallback: T): T => {
    if (!Object.hasOwn(section, name)) return fallback;
    if (found === undefined) problems.push(`${KEY}.${name}`);
    return found ?? fallback;
  };
  const text = (name: 'endpoint' | 'serviceName', valid: (value: string) => boolean): string => {
    const found = propertyOf(section, name, isString);
    return kept(name, found !== undefined && valid(found) ? found : undefined, DEFAULT_OTEL[name]);
  };
  const count = (
    name: 'sample' | 'minSpanMs' | 'maxSpansPerSecond',
    valid: (value: number) => boolean,
  ): number => {
    const found = propertyOf(section, name, isNumber);
    return kept(name, found !== undefined && valid(found) ? found : undefined, DEFAULT_OTEL[name]);
  };
  const days = Object.hasOwn(section, 'removeFilesAfterDays')
    ? propertyOf(section, 'removeFilesAfterDays', isNumber)
    : 0;
  const isLimit = days === 0 || (days !== undefined && isWhole(days, TELEMETRY_OLD_DAYS));
  if (!isLimit) problems.push(`${KEY}.removeFilesAfterDays`);
  return {
    otel: {
      ...(isLimit && days > 0 ? { removeFilesAfterDays: days } : {}),
      enabled: kept('enabled', propertyOf(section, 'enabled', isBoolean), DEFAULT_OTEL.enabled),
      endpoint: text('endpoint', (value) => tracesURLOf(value) !== undefined),
      serviceName: text('serviceName', (value) => SERVICE.test(value)),
      sample: count('sample', (value) => value >= 0 && value <= 1),
      minSpanMs: count('minSpanMs', (value) => isWhole(value, 0)),
      maxSpansPerSecond: count('maxSpansPerSecond', (value) => isWhole(value, 1)),
    },
  };
}

export function gaugesIn(root: unknown, problems: string[]): { readonly gauges?: GaugesConfig } {
  const section = sectionRecordIn(root, 'gauges', problems);
  if (section === undefined) return {};
  if (!Object.hasOwn(section, 'everySeconds')) return { gauges: DEFAULT_GAUGES };
  const everySeconds = propertyOf(section, 'everySeconds', isNumber);
  if (everySeconds === undefined || !isWhole(everySeconds, 0)) {
    problems.push('gauges.everySeconds');
    return { gauges: DEFAULT_GAUGES };
  }
  return { gauges: { everySeconds } };
}
