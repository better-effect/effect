import type { DirectorConfig } from '@better-effect/zf-model';

export function watchedPaths(config: DirectorConfig): readonly string[] {
  return [
    ...config.selfPaths,
    config.limitsFile,
    config.markersFile,
    ...config.transitionFiles,
    ...config.routeFiles,
    config.modelsFile,
    config.repositoryFile,
    config.inputsBeforeExecutionFile,
    config.roundNumberFile,
    'pnpm-lock.yaml',
  ];
}
