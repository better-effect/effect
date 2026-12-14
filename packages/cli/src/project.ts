import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from './ports.ts';
import type { ImportStyle, ProjectInfo } from './types.ts';

export const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  'be-migration',
]);

export const readPackageJson: (cwd: string, ports: Ports) => Op<Readonly<Record<string, unknown>>> =
  notImplemented;

export const bundlerEntriesOf: (cwd: string, ports: Ports) => Op<readonly string[]> =
  notImplemented;

export const loadProject: (
  cwd: string,
  importStyle: ImportStyle,
  ports: Ports,
  bundlerEntries?: readonly string[],
) => Op<ProjectInfo> = notImplemented;

export const listSourceFiles: (cwd: string, ports: Ports) => Op<readonly string[]> = notImplemented;

export const listLintableFiles: (cwd: string, ports: Ports) => Op<readonly string[]> =
  notImplemented;

export const listMarkdownFiles: (cwd: string, ports: Ports) => Op<readonly string[]> =
  notImplemented;

export const effectStillImported: (
  cwd: string,
  files: readonly string[],
  ports: Ports,
) => Op<readonly string[]> = notImplemented;

export const filesImportingEffect: (
  cwd: string,
  files: readonly string[],
  ports: Ports,
) => Op<readonly string[]> = notImplemented;
