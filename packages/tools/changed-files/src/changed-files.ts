import { notImplemented } from '@better-effect/kernel';
import type { Environment } from './pr-identity.ts';

export const DEFAULT_BASE = 'origin/main';
export const GIT_VARIABLE_PREFIX = 'GIT_';
export const GUEST_GIT_DIR = 'CHANGED_LINT_GUEST_GIT_DIR';
export const WORKTREE_HEAD = 'HEAD';
export const PR_HEAD_REF = 'refs/changed-lint/head';

export type ChangedFiles =
  | { readonly ok: true; readonly enforced: boolean; readonly files: readonly string[] }
  | { readonly ok: false; readonly reason: string };

export interface SweepRange {
  readonly base: string;
  readonly head: string;
  readonly queue: boolean;
}

export type SweepRangeResult =
  | { readonly ok: true; readonly range: SweepRange }
  | { readonly ok: false; readonly reason: string };

export type GitResult =
  | { readonly ok: true; readonly output: string }
  | { readonly ok: false; readonly detail: string };

export interface FileScope {
  readonly files: Readonly<RegExp>;
  readonly data: Readonly<RegExp>;
  readonly manifest: string;
}

export interface ChangedFilesOptions {
  readonly scope: FileScope;
  readonly head?: string;
}

export type ChangedPaths =
  | { readonly ok: true; readonly fork: string; readonly files: readonly string[] }
  | { readonly ok: false; readonly reason: string };

export const git: (root: string, args: readonly string[], environment: Environment) => GitResult =
  notImplemented;

export const inScope: (file: string, scope: FileScope) => boolean = notImplemented;

export const changedPaths: (
  root: string,
  base: string,
  environment: Environment,
  head?: string,
) => ChangedPaths = notImplemented;

export const changedFiles: (
  root: string,
  base: string,
  environment: Environment,
  options: ChangedFilesOptions,
) => ChangedFiles = notImplemented;

export const sweepRange: (
  root: string,
  base: string,
  environment: Environment,
) => SweepRangeResult = notImplemented;
