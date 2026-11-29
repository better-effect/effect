import { argv } from 'node:process';

/** Stub body shared by all unimplemented exports. */
function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

/** Shortest normalised line (in characters) that counts as shared. */
export const MIN_SHARED_LINE_LENGTH = 40;

/** File extensions that are compared. */
export const TEXT_EXTENSIONS: readonly string[] = [
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.md',
  '.json',
];

/** Folder names that are never scanned. */
export const SKIPPED_DIRECTORIES: readonly string[] = [
  'node_modules',
  'dist',
  'out-tsc',
  '.nx',
  'coverage',
  'artifacts',
  '.git',
];

export function normaliseLine(line: string): string {
  return notImplemented(line);
}

export interface LineLocation {
  readonly file: string;
  readonly line: number;
}

/** First location per normalised line; files are relative to `root`. */
export function collectLines(root: string, minLength: number): ReadonlyMap<string, LineLocation> {
  return notImplemented(root, minLength);
}

export interface SharedLine {
  readonly text: string;
  readonly ours: LineLocation;
  readonly upstream: LineLocation;
}

export function findSharedLines(
  ours: ReadonlyMap<string, readonly LineLocation[]>,
  upstream: ReadonlyMap<string, LineLocation>,
  allowed: ReadonlySet<string>,
): readonly SharedLine[] {
  return notImplemented(ours, upstream, allowed);
}

/** `root` may be a file or a directory; locations keep the cwd-relative path. */
export function collectAllLocations(
  root: string,
  minLength: number,
): ReadonlyMap<string, readonly LineLocation[]> {
  return notImplemented(root, minLength);
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return notImplemented(args, cwd);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
