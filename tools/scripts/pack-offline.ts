import { argv } from 'node:process';

/** Stub body shared by all unimplemented exports. */
function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

export interface PackageDir {
  readonly dir: string;
  readonly name: string;
}

/** Packages under `packagesRoot` whose manifest is not `"private": true`. */
export function listPublishable(packagesRoot: string): readonly PackageDir[] {
  return notImplemented(packagesRoot);
}

/** Problems found in a packed manifest; `files` are tarball-relative, without the `package/` prefix. */
export function validatePacked(manifest: unknown, files: readonly string[]): readonly string[] {
  return notImplemented(manifest, files);
}

export interface SumEntry {
  readonly file: string;
  readonly sha256: string;
}

export function formatSums(entries: readonly SumEntry[]): string {
  return notImplemented(entries);
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return notImplemented(args, cwd);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
