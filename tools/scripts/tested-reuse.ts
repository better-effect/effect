import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process, { argv, cwd } from 'node:process';
import { pathToFileURL } from 'node:url';

export const RSTEST_BIN = 'node_modules/.bin/rstest';

export const RSTEST_LIST_ARGS: readonly string[] = ['list', '--hideSkippedTests', '--json'];

export const RECIPE_PACKAGE_DIR = 'packages/cli';

const PACKAGES_DIR = 'packages';
const RECIPE_REGISTRY_FILE = 'packages/cli/src/generate.ts';
const RECIPE_REGISTRY_EXPORT = 'TEMPLATES';
const USAGE = 'usage: pnpm release:check (no arguments)';
const LIST_FOLDER_PREFIX = 'tested-reuse-list-';
const LIST_FILE = 'cases.json';

export interface WorkspaceReader {
  listPackageDirs: () => readonly string[] | undefined;
  readText: (path: string) => string | undefined;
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

interface Finding {
  readonly path: string;
  readonly line: string;
}

type Manifest = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function manifestOf(text: string): Manifest | undefined {
  const parsed: unknown = JSON.parse(text);
  return isRecord(parsed) && typeof parsed['name'] === 'string' ? parsed : undefined;
}

function byPath(first: Finding, second: Finding): number {
  if (first.path !== second.path) return first.path < second.path ? -1 : 1;
  if (first.line === second.line) return 0;
  return first.line < second.line ? -1 : 1;
}

function createListings(lister: CaseLister, failed: Set<string>) {
  const known = new Map<string, readonly CollectedCase[] | undefined>();
  return (dir: string): readonly CollectedCase[] => {
    if (!known.has(dir)) {
      const listing = lister(dir);
      known.set(dir, listing);
      if (listing === undefined) failed.add(`${PACKAGES_DIR}/${dir}`);
    }
    return known.get(dir) ?? [];
  };
}

type ListingOf = (dir: string) => readonly CollectedCase[];

interface PackageResult {
  readonly counted: boolean;
  readonly findings: readonly Finding[];
}

function packageResult(
  reader: WorkspaceReader,
  listingOf: ListingOf,
  failed: ReadonlySet<string>,
  dir: string,
): PackageResult {
  const location = `${PACKAGES_DIR}/${dir}`;
  const text = reader.readText(`${location}/package.json`);
  const manifest = text === undefined ? undefined : manifestOf(text);
  if (text === undefined) return { counted: false, findings: [] };
  if (manifest === undefined) {
    const line = `${location}: package.json is not an object with a name`;
    return { counted: false, findings: [{ path: location, line }] };
  }
  if (manifest['private'] === true) return { counted: false, findings: [] };
  const untested = listingOf(dir).length === 0 && !failed.has(location);
  const line = `${location} has no runnable test case`;
  return { counted: true, findings: untested ? [{ path: location, line }] : [] };
}

function recipeFindings(
  recipes: readonly Recipe[],
  listingOf: ListingOf,
  failed: ReadonlySet<string>,
): readonly Finding[] {
  return recipes.flatMap((found) => {
    const names = listingOf(path.posix.basename(found.packageDir)).map((one) => one.name);
    const untested =
      !failed.has(found.packageDir) && !names.some((name) => name.includes(found.id));
    const line = `recipe ${found.id} (${found.packageDir}) has no runnable test whose name contains it`;
    return untested ? [{ path: found.packageDir, line }] : [];
  });
}

export function testedReuse(
  reader: WorkspaceReader,
  lister: CaseLister,
  recipes: readonly Recipe[],
): TestedReuseReport {
  const failed = new Set<string>();
  const listingOf = createListings(lister, failed);
  const results = (reader.listPackageDirs() ?? []).map((dir) =>
    packageResult(reader, listingOf, failed, dir),
  );
  const findings = [
    ...results.flatMap((result) => result.findings),
    ...recipeFindings(recipes, listingOf, failed),
  ];
  return {
    packages: results.filter((result) => result.counted).length,
    recipes: recipes.length,
    problems: findings.toSorted(byPath).map((finding) => finding.line),
    failed: [...failed].toSorted(),
  };
}

export function diskReader(root: string): WorkspaceReader {
  const base = path.join(root, PACKAGES_DIR);
  return {
    listPackageDirs: () =>
      existsSync(base)
        ? readdirSync(base, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name)
            .toSorted()
        : undefined,
    readText: (file) => {
      const target = path.join(root, file);
      return existsSync(target) ? readFileSync(target, 'utf8') : undefined;
    },
  };
}

function collectedCase(entry: unknown): CollectedCase | undefined {
  if (!isRecord(entry) || entry['type'] !== 'case') return undefined;
  const { file, name } = entry;
  return typeof file === 'string' && typeof name === 'string' ? { file, name } : undefined;
}

function casesIn(output: string): readonly CollectedCase[] {
  const parsed: unknown = JSON.parse(output);
  const entries: readonly unknown[] = Array.isArray(parsed) ? parsed : [];
  return entries.flatMap((entry) => collectedCase(entry) ?? []);
}

function readListing(
  bin: string,
  root: string,
  packageDir: string,
): readonly CollectedCase[] | undefined {
  const folder = mkdtempSync(path.join(tmpdir(), LIST_FOLDER_PREFIX));
  const output = path.join(folder, LIST_FILE);
  try {
    const ran = spawnSync(bin, [...RSTEST_LIST_ARGS, output], {
      cwd: path.join(root, PACKAGES_DIR, packageDir),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const ended = ran.error === undefined && ran.status === 0 && existsSync(output);
    return ended ? casesIn(readFileSync(output, 'utf8')) : undefined;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export function rstestLister(bin: string, root: string): CaseLister {
  return (packageDir) => readListing(bin, root, packageDir);
}

const loadRecipes: RegistryLoader = async (root) => {
  const loaded: unknown = await import(pathToFileURL(path.join(root, RECIPE_REGISTRY_FILE)).href);
  return isRecord(loaded) ? loaded[RECIPE_REGISTRY_EXPORT] : undefined;
};

function setupFailure(reason: string): number {
  console.error(`tested-reuse: ${reason}; nothing was checked`);
  return 2;
}

function summaryOf(report: TestedReuseReport): string {
  const counts = `${String(report.packages)} packages, ${String(report.recipes)} recipes`;
  return `tested-reuse: ${counts}, ${String(report.problems.length)} without tests`;
}

export async function main(
  args: readonly string[],
  root: string,
  recipesOf: RegistryLoader,
  lister: CaseLister,
): Promise<number> {
  if (args.length > 0) {
    console.error(USAGE);
    return 2;
  }
  const reader = diskReader(root);
  if (reader.listPackageDirs() === undefined) return setupFailure(`no ${PACKAGES_DIR} folder`);
  const templates = await recipesOf(root);
  if (!isRecord(templates))
    return setupFailure('the recipe registry is not an object of templates');
  const recipes = Object.keys(templates).map((id) => ({ id, packageDir: RECIPE_PACKAGE_DIR }));
  const report = testedReuse(reader, lister, recipes);
  if (report.failed.length > 0)
    return setupFailure(`rstest list failed in ${report.failed.join(', ')}`);
  for (const problem of report.problems) console.error(problem);
  console.log(summaryOf(report));
  return report.problems.length > 0 ? 1 : 0;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(
    argv.slice(2),
    cwd(),
    loadRecipes,
    rstestLister(path.join(cwd(), RSTEST_BIN), cwd()),
  );
}
