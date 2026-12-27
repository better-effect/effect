import { isRecord } from '@better-effect/kernel/guards';
import { LAYOUT_VALUES, PLATFORM_VALUES, REACT_VALUES } from './detect.ts';
import type { DetectionId } from './detect.ts';

export const INIT_OVERRIDE_KEY = 'better-effect';

export const OVERRIDE_VALUES: Readonly<Record<DetectionId, readonly string[]>> = Object.freeze({
  layout: LAYOUT_VALUES,
  platform: PLATFORM_VALUES,
  react: REACT_VALUES,
});

export type InitOverrides = Readonly<Partial<Record<DetectionId, string>>>;

export interface ReadOverrides {
  readonly overrides: InitOverrides;
  readonly problems: readonly string[];
}

export function overridePath(key: string): string {
  return `"${INIT_OVERRIDE_KEY}".init.${key}`;
}

function isDetectionId(key: string): key is DetectionId {
  return Object.hasOwn(OVERRIDE_VALUES, key);
}

function rejected(problem: string): ReadOverrides {
  return { overrides: {}, problems: [problem] };
}

function readEntry(key: string, value: unknown): ReadOverrides {
  if (!isDetectionId(key)) {
    const keys = Object.keys(OVERRIDE_VALUES).join(', ');
    return rejected(`ignored ${overridePath(key)}: allowed keys are ${keys}`);
  }
  const allowed = OVERRIDE_VALUES[key];
  if (typeof value === 'string' && allowed.includes(value)) {
    return { overrides: { [key]: value }, problems: [] };
  }
  return rejected(
    `ignored ${overridePath(key)} = ${JSON.stringify(value)}: allowed values are ${allowed.join(', ')}`,
  );
}

function readEntries(init: unknown): ReadOverrides {
  if (!isRecord(init)) {
    const keys = Object.keys(OVERRIDE_VALUES).join(', ');
    return rejected(
      `ignored "${INIT_OVERRIDE_KEY}".init: expected an object with the keys ${keys}`,
    );
  }
  const entries = Object.entries(init).map(([key, value]) => readEntry(key, value));
  return {
    overrides: Object.fromEntries(entries.flatMap((entry) => Object.entries(entry.overrides))),
    problems: entries.flatMap((entry) => entry.problems),
  };
}

export function readInitOverrides(manifest: Readonly<Record<string, unknown>>): ReadOverrides {
  const section = manifest[INIT_OVERRIDE_KEY];
  if (section === undefined) return { overrides: {}, problems: [] };
  if (!isRecord(section)) {
    return rejected(`ignored "${INIT_OVERRIDE_KEY}": expected an object with an init object`);
  }
  const init = section['init'];
  return init === undefined ? { overrides: {}, problems: [] } : readEntries(init);
}
