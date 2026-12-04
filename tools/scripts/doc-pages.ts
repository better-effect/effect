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

export const planPages: (
  root: string,
  packageDirs: readonly string[],
) => readonly PackagePlan[] = () => {
  throw new Error('not implemented');
};

export const generatePages: (
  root: string,
  packageDirs: readonly string[],
) => readonly PageProblem[] = () => {
  throw new Error('not implemented');
};

export const checkPages: (
  root: string,
  packageDirs: readonly string[],
) => readonly PageProblem[] = () => {
  throw new Error('not implemented');
};

export const main: (args: readonly string[], cwd: string) => number = () => {
  throw new Error('not implemented');
};
