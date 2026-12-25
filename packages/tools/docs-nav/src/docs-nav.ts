import type { Err, Ok } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { DocsNavError } from './docs-nav-error.ts';
import type { NavKind, NavPaths } from './docs-nav-model.ts';

export const NAV_FILES: Readonly<Record<NavKind, string>> = Object.freeze({
  guide: 'nav/guide.json',
  site: 'nav/site.json',
  v3: 'nav/v3.json',
  blog: 'nav/blog.json',
});
export const ORDER_FILE = 'nav-order.json';
export const TITLES_FILE = 'nav-titles.json';
export const USAGE = 'docs-nav --bundles <folder> --site <folder> [--write]';

export const checkNav: (
  root: string,
  paths: NavPaths,
) => Ok<readonly string[]> | Err<DocsNavError> = notImplemented;

export const writeNav: (root: string, paths: NavPaths) => Ok<void> | Err<DocsNavError> =
  notImplemented;

export const main: (args: readonly string[], cwd: string) => number = notImplemented;
