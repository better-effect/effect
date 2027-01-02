import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { relative, resolve, sep } from 'node:path';
import { filesImportingEffect, listLintableFiles } from '../project.ts';
import type { Ports } from '../ports.ts';
import type { CheckPreset } from '../types.ts';
import { isInScope } from './fix-agent-scope.ts';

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

export const POLISH_PRESET: CheckPreset = 'polish';

export const POLISH_PRESETS: readonly CheckPreset[] = Object.freeze([
  MIGRATE_PRESET,
  POLISH_PRESET,
]);

const LEVEL_RANK: Readonly<Record<PresetLevel, number>> = Object.freeze({
  off: 0,
  warn: 1,
  error: 2,
});

function isLevel(value: unknown): value is PresetLevel {
  return value === 'error' || value === 'warn' || value === 'off';
}

export function scopeOf(cwd: string, files: readonly string[]): readonly string[] {
  return files.map((file) => relative(cwd, resolve(cwd, file)).split(sep).join('/'));
}

export function choosePresets(
  effectFiles: readonly string[],
  scope: readonly string[],
): readonly CheckPreset[] {
  return effectFiles.some((file) => isInScope(file, scope)) ? EFFECT_PRESETS : PLAIN_PRESETS;
}

export const detectPresets = (
  cwd: string,
  ports: Ports,
  scope: readonly string[],
): Op<DetectedPresets> =>
  op('detectPresets')(async (ctx): Promise<DetectedPresets> => {
    const listed = await ctx.use(listLintableFiles(cwd, ports));
    const inside = listed.filter((file) => isInScope(file, scope));
    const effectFiles = await ctx.use(filesImportingEffect(cwd, inside, ports));
    return { presets: choosePresets(effectFiles, scope), effectFiles };
  });

export function stricterLevel(left: PresetLevel, right: PresetLevel): PresetLevel {
  return LEVEL_RANK[left] >= LEVEL_RANK[right] ? left : right;
}

function levelOf(value: unknown): PresetLevel | undefined {
  const level = isArray(value) ? value[0] : value;
  return isLevel(level) ? level : undefined;
}

function entryRules(entry: unknown): readonly (readonly [string, PresetLevel])[] {
  const rules = isRecord(entry) ? entry['rules'] : undefined;
  if (!isRecord(rules)) return [];
  const named: (readonly [string, PresetLevel])[] = [];
  for (const [id, value] of Object.entries(rules)) {
    const level = levelOf(value);
    if (level !== undefined) named.push([id.slice(id.lastIndexOf('/') + 1), level]);
  }
  return named;
}

function entryOptions(entry: unknown): readonly (readonly [string, readonly unknown[]])[] {
  const rules = isRecord(entry) ? entry['rules'] : undefined;
  if (!isRecord(rules)) return [];
  return Object.entries(rules).flatMap(([id, value]) =>
    isArray(value) && value.length > 1
      ? [[id.slice(id.lastIndexOf('/') + 1), value.slice(1)] as const]
      : [],
  );
}

function configEntries(plugin: Readonly<Record<string, unknown>>, preset: CheckPreset): unknown {
  const configs = plugin['configs'];
  return isRecord(configs) ? configs[preset] : undefined;
}

export function mergedOptions(
  plugin: Readonly<Record<string, unknown>>,
  presets: readonly CheckPreset[],
): ReadonlyMap<string, readonly unknown[]> {
  return new Map(
    presets.flatMap((preset) => {
      const entries = configEntries(plugin, preset);
      return isArray(entries) ? entries.flatMap((entry) => entryOptions(entry)) : [];
    }),
  );
}

export function mergedLevels(
  plugin: Readonly<Record<string, unknown>>,
  presets: readonly CheckPreset[],
): ReadonlyMap<string, PresetLevel> {
  const merged = new Map<string, PresetLevel>();
  for (const preset of presets) {
    const entries = configEntries(plugin, preset);
    if (!isArray(entries)) continue;
    for (const entry of entries) {
      for (const [name, level] of entryRules(entry)) {
        const known = merged.get(name);
        merged.set(name, known === undefined ? level : stricterLevel(known, level));
      }
    }
  }
  return merged;
}
