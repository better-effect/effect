import type { InternalSetting } from '../catalogue.ts';
import { CHANGED_SOURCES, TEST, TOOLING_PACKAGES } from './globs.ts';

export const TEST_SHAPES_REASON =
  'test code builds floating ops, Effect-shaped data and plain failure classes on purpose';
export const TEST_PROBES_REASON = 'T-990';
export const OLD_TAG_REASON = 'T-1139';
export const UNREACHABLE_REASON = 'T-1525';
export const GENERIC_ERROR_REASON = 'until #609';
export const THROW_FIXTURES_REASON = 'rule fixtures throw on purpose (#2593)';

export function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export function rootOff(files: readonly string[], reason: string): InternalSetting {
  return Object.freeze({ gate: 'root', level: 'off', files, reason });
}

export function testOff(reason: string): InternalSetting {
  return rootOff(TEST, reason);
}

export function changedError(options: Readonly<Record<string, unknown>>): InternalSetting {
  const fixed = Object.freeze([Object.freeze(options)]);
  return Object.freeze({ gate: 'changed', level: 'error', options: fixed });
}

export const CHANGED_ON: InternalSetting = Object.freeze({ gate: 'changed', level: 'error' });

const OFF_EVERYWHERE: InternalSetting = Object.freeze({ gate: 'changed', level: 'off' });
const ON_SOURCES: InternalSetting = Object.freeze({
  gate: 'changed',
  level: 'error',
  files: CHANGED_SOURCES,
});
const OFF_IN_TOOLING: InternalSetting = Object.freeze({
  gate: 'changed',
  level: 'off',
  files: TOOLING_PACKAGES,
});

export const SOURCES_ONLY: readonly InternalSetting[] = Object.freeze([OFF_EVERYWHERE, ON_SOURCES]);
export const RUNTIME_SOURCES_ONLY: readonly InternalSetting[] = Object.freeze([
  ...SOURCES_ONLY,
  OFF_IN_TOOLING,
]);

export function asRoot(settings: readonly InternalSetting[]): readonly InternalSetting[] {
  return Object.freeze(settings.map((setting) => Object.freeze({ ...setting, gate: 'root' })));
}

export function bothGates(settings: readonly InternalSetting[]): readonly InternalSetting[] {
  return Object.freeze([...settings, ...asRoot([CHANGED_ON, ...settings])]);
}

export const ROOT_ERROR: InternalSetting = Object.freeze({ gate: 'root', level: 'error' });
export const ROOT_WARN: InternalSetting = Object.freeze({ gate: 'root', level: 'warn' });

export function rootOffForRepo(reason: string): InternalSetting {
  return Object.freeze({ gate: 'root', level: 'off', reason });
}
