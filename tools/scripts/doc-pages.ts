import { notImplemented } from '@better-effect/kernel';
import type { PageProblem } from './doc-pages-model.ts';

export interface PageWrite {
  readonly file: string;
  readonly text: string;
}

export interface PackagePlan {
  readonly packageDir: string;
  readonly writes: readonly PageWrite[];
  readonly deletes: readonly string[];
  readonly problems: readonly PageProblem[];
}

export const planPages: (root: string, packageDirs: readonly string[]) => readonly PackagePlan[] =
  notImplemented;

export const generatePages: (
  root: string,
  packageDirs: readonly string[],
) => readonly PageProblem[] = notImplemented;

export const checkPages: (root: string, packageDirs: readonly string[]) => readonly PageProblem[] =
  notImplemented;

export const main: (args: readonly string[], cwd: string) => number = notImplemented;
