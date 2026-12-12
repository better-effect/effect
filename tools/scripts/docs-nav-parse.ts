import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { DocsNavError } from './docs-nav-error.ts';
import type { NavOrder, NavPage } from './docs-nav-model.ts';

export interface ParsedNav {
  readonly guide: readonly NavPage[];
  readonly site: readonly NavPage[];
  readonly v3: readonly NavPage[];
  readonly blog: readonly NavPage[];
}

export const parseBundles: (
  files: Readonly<Record<string, string>>,
) => Result<ParsedNav, DocsNavError> = notImplemented;

export const parseOrder: (text: string) => Result<NavOrder, DocsNavError> = notImplemented;
