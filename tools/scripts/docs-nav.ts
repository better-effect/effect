import { argv } from 'node:process';
import type { SyncResult } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { DocsNavError } from './docs-nav-error.ts';

export const NAV_FILE = 'docs/site/nav.json';
export const ORDER_FILE = 'docs/site/nav-order.json';
export const TITLES_FILE = 'docs/site/nav-titles.json';
export const BUNDLES_DIR = 'docs/conversion';
export const USAGE = 'node tools/scripts/docs-nav.ts [--write]';

export const checkNav: (root: string) => SyncResult<readonly string[], DocsNavError> =
  notImplemented;

export const writeNav: (root: string) => SyncResult<void, DocsNavError> = notImplemented;

export const main: (args: readonly string[], cwd: string) => number = notImplemented;

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.cwd());
}
