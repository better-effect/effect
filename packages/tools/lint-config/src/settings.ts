import type { CatalogueRow } from '@better-effect/lint';
import type { InternalSetting, Scope } from '@better-effect/lint/internal';

export function rootOff(files: Scope, reason: string): InternalSetting {
  return Object.freeze({ gate: 'root', level: 'off', files, reason });
}

export function changedError(options: Readonly<Record<string, unknown>>): InternalSetting {
  const fixed = Object.freeze([Object.freeze(options)]);
  return Object.freeze({ gate: 'changed', level: 'error', options: fixed });
}

export function on(files: Scope, options?: readonly unknown[]): InternalSetting {
  return { gate: 'root', level: 'error', files, ...(options === undefined ? {} : { options }) };
}

export const CHANGED_ON: InternalSetting = Object.freeze({ gate: 'changed', level: 'error' });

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

export function defaultSettings(row: CatalogueRow): readonly InternalSetting[] {
  if (row.status !== 'built' || row.kind === 'borrowed') return [];
  if (row.kind === 'migrate') return [CHANGED_ON, ROOT_ERROR];
  if (!row.presets.includes('recommended')) return [CHANGED_ON];
  return [{ gate: 'root', level: row.severity }, CHANGED_ON];
}

export interface SettingScopes {
  readonly test: Scope;
  readonly sources: Scope;
  readonly tooling: Scope;
}

export interface ScopedSettings {
  readonly testOff: (reason: string) => InternalSetting;
  readonly sourcesOnly: readonly InternalSetting[];
  readonly runtimeSourcesOnly: readonly InternalSetting[];
}

export function scopedSettings({ test, sources, tooling }: SettingScopes): ScopedSettings {
  const offEverywhere: InternalSetting = Object.freeze({ gate: 'changed', level: 'off' });
  const onSources: InternalSetting = Object.freeze({
    gate: 'changed',
    level: 'error',
    files: sources,
  });
  const offInTooling: InternalSetting = Object.freeze({
    gate: 'changed',
    level: 'off',
    files: tooling,
  });
  const sourcesOnly = Object.freeze([offEverywhere, onSources]);
  return Object.freeze({
    testOff: (reason: string): InternalSetting => rootOff(test, reason),
    sourcesOnly,
    runtimeSourcesOnly: Object.freeze([...sourcesOnly, offInTooling]),
  });
}
