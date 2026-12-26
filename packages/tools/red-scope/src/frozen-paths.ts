import type { RedScopeSettings } from './settings.ts';

export function isFrozenPath(filePath: string, settings: RedScopeSettings): boolean {
  if (settings.neverFrozen.test(filePath)) {
    return false;
  }
  return settings.frozenPatterns.some((pattern) => pattern.test(filePath));
}

export function nulPaths(output: string): readonly string[] {
  return output.split('\0').filter((file) => file !== '');
}
