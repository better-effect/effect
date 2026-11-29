import { argv } from 'node:process';

/** Stub body shared by all unimplemented exports. */
function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

/** Path patterns (POSIX separators) that are frozen once the RED commit exists. */
export const FROZEN_PATTERNS: readonly RegExp[] = [
  /(^|\/)(test|fixtures|fixture|__snapshots__)\//,
  /\.spec\.ts$/,
  /\.feature\.md$/,
  /^tools\/lint-fixtures\//,
];

export function isFrozenPath(path: string): boolean {
  return notImplemented(path);
}

export function listChangedPaths(options: {
  readonly cwd: string;
  readonly sha: string;
  readonly committed: boolean;
}): readonly string[] {
  return notImplemented(options);
}

export function hashFeatureFiles(cwd: string): Readonly<Record<string, string>> {
  return notImplemented(cwd);
}

export function compareManifest(
  recorded: Readonly<Record<string, string>>,
  current: Readonly<Record<string, string>>,
): readonly string[] {
  return notImplemented(recorded, current);
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return notImplemented(args, cwd);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
