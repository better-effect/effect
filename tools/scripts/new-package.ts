import { argv } from 'node:process';

export type PackageKind = 'core' | 'package' | 'plugin';

export interface PackageOptions {
  readonly name: string;
  readonly kind: PackageKind;
  readonly peers: readonly string[];
  readonly description: string;
}

export interface RenderedFile {
  readonly path: string;
  readonly content: string;
}

export class UsageError extends Error {}

function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

/** Renders the standard file set of a package; paths are repo-relative (`packages/<name>/...`). */
export function renderPackage(options: PackageOptions): readonly RenderedFile[] {
  return notImplemented(options);
}

/** Parses CLI arguments; throws `UsageError` on invalid input. */
export function parseArgs(args: readonly string[]): PackageOptions & { readonly dryRun: boolean } {
  return notImplemented(args);
}

/** Adds `./packages/<name>` to the root tsconfig references (sorted, unique). */
export function addRootReference(tsconfigText: string, name: string): string {
  return notImplemented(tsconfigText, name);
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return notImplemented(args, cwd);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
