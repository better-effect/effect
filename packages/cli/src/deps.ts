/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from './ports.ts';
import type { DependencyChange, ProjectInfo } from './types.ts';

/** Exact versions of the `@better-effect/*` packages this CLI release installs from the registry. */
export const RELEASE_VERSIONS: Readonly<Record<string, string>> = {};

/** Where the better-effect packages come from; `files` are the `.tgz` names found in `dir` (the caller lists the directory). */
export type DepSource =
  | { readonly kind: 'registry' }
  | { readonly kind: 'tarballs'; readonly dir: string; readonly files: readonly string[] };

/** One import of a better-effect package in migrated code; `production` is false when only test files import it. */
export interface UsedImport {
  /** Module specifier, for example `@better-effect/core` or `@better-effect/kit/testing`. */
  readonly specifier: string;
  readonly production: boolean;
}

/** What to write into `package.json` and whether to install afterwards. */
export interface DependencyPlan {
  /** Path of the package.json relative to the project root. */
  readonly packageJsonPath: string;
  readonly changes: readonly DependencyChange[];
  readonly install: boolean;
}

/** Result of applying a plan. */
export interface DependencyOutcome {
  readonly changes: readonly DependencyChange[];
  /** Exit code of the install step, `undefined` when it was skipped. */
  readonly installCode: number | undefined;
  /** Package manager output of a failed install. */
  readonly installOutput: string;
  /** 0, or 7 (INTERNAL) when the install failed. */
  readonly exitCode: 0 | 7;
}

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Decides which `@better-effect/*` packages to add (from the imports of migrated code) and which Effect entries to remove; throws when a needed tarball is missing. */
export function planDependencies(
  _project: ProjectInfo,
  _usedImports: readonly UsedImport[],
  _source: DepSource,
  _options?: { readonly install?: boolean },
): DependencyPlan {
  return notImplemented();
}

/** Writes `package.json` (formatting and key order kept) and runs the install step through `ports.exec`. */
export function applyDependencies(
  _project: ProjectInfo,
  _plan: DependencyPlan,
  _ports: Ports,
): Promise<DependencyOutcome> {
  return notImplemented();
}
