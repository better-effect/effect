import { argv } from 'node:process';

/** Stub body shared by all unimplemented exports. */
function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

export interface SizeBudget {
  readonly entry: string;
  readonly limitBytes: number;
}

export interface SizeMeasure {
  readonly raw: number;
  readonly minified: number;
  readonly gzip: number;
  readonly code: string;
}

export function parseBudgets(text: string): ReadonlyMap<string, SizeBudget> {
  return notImplemented(text);
}

export function measure(entryPath: string): Promise<SizeMeasure> {
  return notImplemented(entryPath);
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return notImplemented(args, cwd);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
