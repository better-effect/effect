import { fileURLToPath } from 'node:url';
import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { LintParityError } from './errors.ts';

export type HostName = 'rslint' | 'eslint' | 'oxlint';

export type RunMode = 'lint' | 'fix';

export type FixtureName = 'migrate' | 'recommended';

export interface ParityFinding {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly col: number;
}

export interface ParityDifference {
  readonly finding: ParityFinding;
  readonly presentIn: readonly HostName[];
  readonly missingIn: readonly HostName[];
}

export interface ParityReport {
  readonly identical: boolean;
  readonly differences: readonly ParityDifference[];
}

export type FileTree = Readonly<Record<string, string>>;

export interface AllowList {
  readonly typedOnly: {
    readonly note: string;
    readonly absentIn: readonly HostName[];
    readonly rules: readonly string[];
  };
  readonly hostSpecificIds: readonly { readonly rule: string; readonly note: string }[];
}

export const HOSTS: readonly HostName[] = Object.freeze(['rslint', 'eslint', 'oxlint']);

export const FIXTURE_ROOT: string = Object.freeze(
  fileURLToPath(new URL('../../../../tools/fixtures/lint-parity', import.meta.url)),
);

export const ALLOW_LIST_FILE: string = Object.freeze(
  fileURLToPath(new URL('../lint-parity-allow.json', import.meta.url)),
);

export { LintParityError } from './errors.ts';

export const resolveHostBin: (
  host: HostName,
  nodeModulesRoot: string,
) => Result<string, LintParityError> = notImplemented;

export const prepareHostProject: (
  host: HostName,
  fixture: FixtureName,
  destDir: string,
  fixtureRoot: string,
) => Promise<Result<string, LintParityError>> = notImplemented;

export const runHost: (
  host: HostName,
  cwd: string,
  mode: RunMode,
) => Promise<Result<readonly ParityFinding[], LintParityError>> = notImplemented;

export const readTree: (dir: string) => Promise<Result<FileTree, LintParityError>> = notImplemented;

export const compareHosts: (
  results: Readonly<Record<HostName, readonly ParityFinding[]>>,
) => ParityReport = notImplemented;

export const applyAllowList: (report: ParityReport, allow: AllowList) => ParityReport =
  notImplemented;
