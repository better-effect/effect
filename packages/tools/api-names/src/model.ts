import { notImplemented } from '@better-effect/kernel';

export interface ExportRow {
  readonly package: string;
  readonly name: string;
  readonly renamedFrom: readonly string[];
  readonly replaces: readonly string[];
  readonly decisions: readonly string[];
}

export interface RemovedRow {
  readonly package: string;
  readonly name: string;
  readonly decisions: readonly string[];
}

export interface Register {
  readonly version: 1;
  readonly exports: readonly ExportRow[];
  readonly removed: readonly RemovedRow[];
}

export interface NameChange {
  readonly package: string;
  readonly from: string;
  readonly to: string | null;
  readonly decision: string;
}

export interface ChangeFinding {
  readonly row: number;
  readonly message: string;
}

export interface MappingEntry {
  readonly key: string;
  readonly target: string;
  readonly introduces: readonly string[];
}

export interface ReportExports {
  readonly package: string;
  readonly exports: readonly string[];
}

export function readReportExports(report: string): readonly string[];
export function readReportExports(): readonly string[] {
  return notImplemented();
}
