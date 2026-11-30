import path from 'node:path';

/** The three lint hosts that must agree. */
export type HostName = 'rslint' | 'eslint' | 'oxlint';

/** `lint` only reports; `fix` runs the host's `--fix` and rewrites the files in place. */
export type RunMode = 'lint' | 'fix';

/** Name of a fixture project: one per preset under test. */
export type FixtureName = 'migrate' | 'recommended';

/** One normalised finding, comparable across hosts. */
export interface ParityFinding {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly col: number;
}

/** One finding that not every host reported. */
export interface ParityDifference {
  readonly finding: ParityFinding;
  readonly presentIn: readonly HostName[];
  readonly missingIn: readonly HostName[];
}

/** Result of comparing the findings of the hosts. */
export interface ParityReport {
  readonly identical: boolean;
  readonly differences: readonly ParityDifference[];
}

/** File contents of a tree keyed by path relative to its root. */
export type FileTree = Readonly<Record<string, string>>;

/** Every host, in report order. */
export const HOSTS: readonly HostName[] = ['rslint', 'eslint', 'oxlint'];

/** Folder of the fixture projects (`<name>/src` sources, `<name>/expected` fixed tree). */
export const FIXTURE_ROOT: string = path.resolve(import.meta.dirname, '../fixtures/lint-parity');

/** Allow-list of documented host differences (typed-only rules, borrowed wildcard rule ids). */
export const ALLOW_LIST_FILE: string = path.resolve(import.meta.dirname, 'lint-parity-allow.json');

/** Path of a host's executable under `nodeModulesRoot`; throws a message naming the host when it is not installed. */
export function resolveHostBin(host: HostName, nodeModulesRoot: string): string {
  throw new Error(`not implemented: ${host} ${nodeModulesRoot}`);
}

/** Copies the fixture sources into `destDir`, writes the host's config for the fixture's preset, returns the project folder. */
export function prepareHostProject(
  host: HostName,
  fixture: FixtureName,
  destDir: string,
): Promise<string> {
  return Promise.reject(new Error(`not implemented: ${host} ${fixture} ${destDir}`));
}

/** Runs the real CLI of a host in `cwd` and returns its normalised findings (after the fix in `fix` mode). */
export function runHost(
  host: HostName,
  cwd: string,
  mode: RunMode,
): Promise<readonly ParityFinding[]> {
  return Promise.reject(new Error(`not implemented: ${host} ${cwd} ${mode}`));
}

/** Compares the findings of every host; order of findings does not matter. */
export function compareHosts(
  results: Readonly<Record<HostName, readonly ParityFinding[]>>,
): ParityReport {
  throw new Error(`not implemented: ${String(Object.keys(results).length)} hosts`);
}

/** Reads every file under `dir` (recursively) into a tree keyed by relative path with `/` separators. */
export function readTree(dir: string): Promise<FileTree> {
  return Promise.reject(new Error(`not implemented: ${dir}`));
}
