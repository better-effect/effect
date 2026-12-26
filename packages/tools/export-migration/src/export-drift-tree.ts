import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { TreeError } from './export-drift-error.ts';

export interface ModuleFile {
  readonly path: string;
  readonly id: string;
}

export interface PinnedTree {
  readonly modules: readonly ModuleFile[];
  readonly textOf: (file: string) => string;
  readonly resolveSpecifier: (
    from: string,
    specifier: string,
  ) => Result<string | undefined, TreeError>;
}

export const readPinnedTree: (dir: string, pin: string) => Result<PinnedTree, TreeError> =
  notImplemented;
