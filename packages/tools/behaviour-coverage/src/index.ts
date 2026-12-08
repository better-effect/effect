import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { RowParseError as RowFailure } from './errors.ts';

export { BehaviourCoverageError, RowParseError } from './errors.ts';

export type RowKind = 'spec' | 'open' | 'na';

export interface LedgerRow {
  readonly id: string;
  readonly kind: RowKind;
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

export const LEDGER_ID_PATTERN: Readonly<RegExp> = Object.freeze(/^B-[A-Za-z0-9-]+$/);
export const DEFAULT_ROWS_DIR = 'ai-plans/rows';
export const DEFAULT_LEDGER = 'docs/specs/behaviour-ledger-all.jsonl';
export const DEFAULT_ALLOW_FILE = 'docs/specs/out-of-scope.json';
export const DEFAULT_ENFORCED_FILE = 'tools/scripts/coverage-enforced.json';
export const DEFAULT_PACKAGES_ROOT = 'packages';
export const OUT_OF_SCOPE_PREFIX = 'out-of-scope-';

export const parseRows: (
  text: string,
  file: string,
) => Promise<Result<readonly LedgerRow[], RowFailure>> = notImplemented;

export const scanSpecIds: (text: string) => readonly string[] = notImplemented;

export const computeCoverage: (input: CoverageInput) => readonly PackageCoverage[] = notImplemented;

export const main: (args: readonly string[], cwd: string) => Promise<number> = notImplemented;
