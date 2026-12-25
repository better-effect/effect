import type { DirectorConfig } from '@better-effect/zf-model';
import { pagesOf } from './reload-kinds.ts';

export function watchedPaths(config: DirectorConfig): readonly string[] {
  return [...config.selfPaths, ...pagesOf(config), config.modelsFile, config.repositoryFile];
}

const IGNORED_PARTS: readonly string[] = Object.freeze(['/docs/', '/test/']);
const IGNORED_ENDS: readonly string[] = Object.freeze(['.spec.ts', '.md']);

export function ignoredChange(config: DirectorConfig, path: string): boolean {
  if (watchedPaths(config).includes(path)) return false;
  if (config.selfPaths.every((root) => !path.startsWith(`${root}/`))) return false;
  return (
    IGNORED_PARTS.some((part) => path.includes(part)) ||
    IGNORED_ENDS.some((end) => path.endsWith(end))
  );
}
