import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { ExportMigrationError } from './export-migration-error.ts';
import type { PagePaths } from './migration-paths.ts';
import type { GuideLink } from './render-export-parse.ts';

export { idsIn, parseBundle, splitRow } from './render-export-parse.ts';
export type { ExportRow, Group, GuideLink, ModuleDoc } from './render-export-parse.ts';

export const generate: (
  bundles: ReadonlyMap<string, string>,
  paths: PagePaths,
  guide?: ReadonlyMap<string, GuideLink>,
) => Result<ReadonlyMap<string, string>, ExportMigrationError> = notImplemented;

export const loadGuide: (
  root: string,
  mapping: string,
) => Promise<Result<ReadonlyMap<string, GuideLink>, ExportMigrationError>> = notImplemented;

export const readBundles: (
  root: string,
  bundles: string,
) => Result<ReadonlyMap<string, string>, ExportMigrationError> = notImplemented;

export const drift: (
  root: string,
  pages: string,
  out: ReadonlyMap<string, string>,
) => readonly string[] = notImplemented;

export const main: (args: readonly string[], cwd: string) => Promise<number> = notImplemented;
