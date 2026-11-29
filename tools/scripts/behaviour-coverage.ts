import { argv } from 'node:process';

/** Stub body shared by all unimplemented exports. */
function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

export type RowKind = 'spec' | 'open' | 'na';

export interface LedgerRow {
  readonly id: string;
  readonly kind: RowKind;
}

/** Raised for a malformed row line; `location` is `file:line`. */
export class RowParseError extends Error {
  readonly location: string;

  constructor(message: string, location: string) {
    super(message);
    this.location = location;
  }
}

export function parseRows(text: string, file: string): readonly LedgerRow[] {
  return notImplemented(text, file);
}

/** Bracket form `[B-...]` only, de-duplicated, in order of appearance. */
export function scanSpecIds(text: string): readonly string[] {
  return notImplemented(text);
}

export interface PackageCoverage {
  readonly name: string;
  readonly enforced: boolean;
  readonly spec: number;
  readonly covered: number;
  readonly allowed: number;
  readonly uncovered: readonly string[];
  readonly open: number;
  readonly na: number;
}

export interface CoverageInput {
  readonly rowsByPackage: ReadonlyMap<string, readonly LedgerRow[]>;
  readonly specIds: ReadonlySet<string>;
  readonly allowed: ReadonlySet<string>;
  readonly enforced: ReadonlySet<string>;
}

export function computeCoverage(input: CoverageInput): readonly PackageCoverage[] {
  return notImplemented(input);
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return notImplemented(args, cwd);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
