import path from 'node:path';
import process, { argv, cwd } from 'node:process';

export const RSTEST_BIN = 'node_modules/.bin/rstest';

export const RSTEST_LIST_ARGS: readonly string[] = ['list', '--hideSkippedTests', '--json'];

export const RECIPE_PACKAGE_DIR = 'packages/cli';

export interface WorkspaceReader {
  listPackageDirs(): readonly string[] | undefined;
  readText(path: string): string | undefined;
}

export interface CollectedCase {
  readonly file: string;
  readonly name: string;
}

export type CaseLister = (packageDir: string) => readonly CollectedCase[] | undefined;

export interface Recipe {
  readonly id: string;
  readonly packageDir: string;
}

export interface TestedReuseReport {
  readonly packages: number;
  readonly recipes: number;
  readonly problems: readonly string[];
  readonly failed: readonly string[];
}

export type RegistryLoader = (root: string) => Promise<unknown>;

export const testedReuse: (
  reader: WorkspaceReader,
  lister: CaseLister,
  recipes: readonly Recipe[],
) => TestedReuseReport = () => {
  throw new Error('not implemented');
};

export const diskReader: (root: string) => WorkspaceReader = () => {
  throw new Error('not implemented');
};

export const rstestLister: (bin: string, root: string) => CaseLister = () => {
  throw new Error('not implemented');
};

const loadRecipes: RegistryLoader = () => {
  throw new Error('not implemented');
};

export const main: (
  args: readonly string[],
  root: string,
  recipesOf: RegistryLoader,
  lister: CaseLister,
) => Promise<number> = () => {
  throw new Error('not implemented');
};

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(
    argv.slice(2),
    cwd(),
    loadRecipes,
    rstestLister(path.join(cwd(), RSTEST_BIN), cwd()),
  );
}
