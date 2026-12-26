import { settleSync } from '@better-effect/kernel';
import { readJsonFile } from '@better-effect/tools-io';

export interface HookSettings {
  readonly lintScope: Readonly<RegExp>;
  readonly binFolder: string;
  readonly base: string;
  readonly pushTargets: string;
  readonly buildProject: string;
  readonly redScopeScript: string;
  readonly redScopeConfig: string;
  readonly oxlintConfig: string;
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function scopeOf(value: unknown): Readonly<RegExp> | undefined {
  const pattern = field(value, 'pattern');
  const flags = field(value, 'flags');
  if (typeof pattern !== 'string' || typeof flags !== 'string') return undefined;
  const built = settleSync(() => new RegExp(pattern, flags));
  return built.kind === 'ok' ? built.value : undefined;
}

export function hookSettingsOf(file: string): HookSettings | undefined {
  const read = readJsonFile(file);
  if (read.kind !== 'ok') return undefined;
  const lintScope = scopeOf(field(read.value, 'lintScope'));
  const binFolder = field(read.value, 'binFolder');
  const base = field(read.value, 'base');
  const pushTargets = field(read.value, 'pushTargets');
  const buildProject = field(read.value, 'buildProject');
  const redScopeScript = field(read.value, 'redScopeScript');
  const redScopeConfig = field(read.value, 'redScopeConfig');
  const oxlintConfig = field(read.value, 'oxlintConfig');
  if (lintScope === undefined) return undefined;
  if (typeof binFolder !== 'string' || typeof base !== 'string') return undefined;
  if (typeof pushTargets !== 'string' || typeof buildProject !== 'string') return undefined;
  if (typeof redScopeScript !== 'string' || typeof oxlintConfig !== 'string') return undefined;
  if (typeof redScopeConfig !== 'string') return undefined;
  const scripts = { redScopeScript, redScopeConfig, oxlintConfig };
  return { lintScope, binFolder, base, pushTargets, buildProject, ...scripts };
}
