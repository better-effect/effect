// eslint-disable-next-line import/no-extraneous-dependencies, node/no-unpublished-import -- RED stub, GREEN removes the notImplemented import
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { CheckPreset } from '../types.ts';

export type PresetLevel = 'error' | 'warn' | 'off';

export interface DetectedPresets {
  readonly presets: readonly CheckPreset[];
  readonly effectFiles: readonly string[];
}

export const STRICT_PRESET: CheckPreset = 'strict';

export const MIGRATE_PRESET: CheckPreset = 'migrate-from-effect';

export const PLAIN_PRESETS: readonly CheckPreset[] = Object.freeze([STRICT_PRESET]);

export const EFFECT_PRESETS: readonly CheckPreset[] = Object.freeze([
  MIGRATE_PRESET,
  STRICT_PRESET,
]);

export const UPGRADE_PRESETS: readonly CheckPreset[] = Object.freeze([MIGRATE_PRESET]);

export const scopeOf: (cwd: string, files: readonly string[]) => readonly string[] = notImplemented;

export const choosePresets: (
  effectFiles: readonly string[],
  scope: readonly string[],
) => readonly CheckPreset[] = notImplemented;

export const detectPresets: (
  cwd: string,
  ports: Ports,
  scope: readonly string[],
) => Promise<DetectedPresets> = notImplemented;

export const stricterLevel: (left: PresetLevel, right: PresetLevel) => PresetLevel = notImplemented;

export const mergedLevels: (
  plugin: Readonly<Record<string, unknown>>,
  presets: readonly CheckPreset[],
) => ReadonlyMap<string, PresetLevel> = notImplemented;
