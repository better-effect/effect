import type { BuildResult } from 'esbuild';

export type RuntimeTarget = 'browser' | 'workers';

export interface RuntimeBuild {
  readonly platform: 'browser' | 'neutral';
  readonly conditions: readonly string[];
  readonly mainFields: readonly string[];
}

export interface LibraryPackage {
  readonly folder: string;
  readonly name: string;
  readonly peers: readonly string[];
}

export const LIBRARY_TAG = 'scope:lib';
export const SOURCE_CONDITION = '@better-effect/source';
export const RUNTIME_SYNTAX_TARGET = 'es2022';
export const RUNTIME_MAIN_FIELDS: readonly string[] = ['browser', 'module', 'main'];
export const WORKERS_CONDITIONS: readonly string[] = ['workerd', 'worker', 'browser'];
export const NO_NODE_BUILTINS_PLUGIN = 'no-node-builtins';

export const RUNTIME_TARGETS: Readonly<Record<RuntimeTarget, RuntimeBuild>> = {
  browser: {
    platform: 'browser',
    conditions: [SOURCE_CONDITION],
    mainFields: RUNTIME_MAIN_FIELDS,
  },
  workers: {
    platform: 'neutral',
    conditions: [SOURCE_CONDITION, ...WORKERS_CONDITIONS],
    mainFields: RUNTIME_MAIN_FIELDS,
  },
};

export const libraryPackages: (root: string) => Promise<readonly LibraryPackage[]> = () => {
  throw new Error('not implemented');
};

export const bundleRootEntry: (
  library: LibraryPackage,
  target: RuntimeTarget,
) => Promise<BuildResult> = () => {
  throw new Error('not implemented');
};
