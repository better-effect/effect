import { isDeepStrictEqual } from 'node:util';
import type { DirectorConfig } from '@better-effect/zf-model';

export type ChangeKind = 'code' | 'config' | 'pages';

export const START_KEYS: readonly (keyof DirectorConfig)[] = Object.freeze([
  'attemptsFolder',
  'changeFeed',
  'detachedJobs',
  'earlierScratchFolders',
  'finish',
  'ghBudget',
  'git',
  'github',
  'harnesses',
  'heavyQueue',
  'jobs',
  'modelsFile',
  'nxCacheFolder',
  'processEntry',
  'processFolder',
  'repositoryFile',
  'retention',
  'scratchFolder',
  'selfPaths',
  'sessionChecks',
  'telemetryCheck',
  'trustedLogins',
  'worktreesFolder',
]);

export function pagesOf(config: DirectorConfig): readonly string[] {
  return [
    config.limitsFile,
    config.markersFile,
    ...config.transitionFiles,
    ...config.routeFiles,
    config.inputsBeforeExecutionFile,
    config.roundNumberFile,
  ];
}

export function changeKindOf(
  config: DirectorConfig,
  configPath: string,
  changed: string,
): ChangeKind {
  if (changed === configPath) return 'config';
  return pagesOf(config).includes(changed) ? 'pages' : 'code';
}

export function changedKeys(was: DirectorConfig, next: DirectorConfig): readonly string[] {
  const before = new Map<string, unknown>(Object.entries(was));
  const after = new Map<string, unknown>(Object.entries(next));
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((key) => !isDeepStrictEqual(before.get(key), after.get(key)))
    .toSorted((one, two) => one.localeCompare(two));
}

export function startKeysIn(keys: readonly string[]): readonly string[] {
  const atStart: readonly string[] = START_KEYS;
  return keys.filter((key) => atStart.includes(key));
}
