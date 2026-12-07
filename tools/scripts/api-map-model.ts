import type { Links } from './api-map-links.ts';
import type { ModuleDoc } from './render-export-migration.ts';

export type ExportKind =
  | 'class'
  | 'function'
  | 'const'
  | 'namespace'
  | 'enum'
  | 'interface'
  | 'type'
  | 'other';
export type RowStatus = 'built' | 'missing' | 'extra';

export interface ExportInfo {
  readonly name: string;
  readonly kinds: readonly ExportKind[];
  readonly file: string;
  readonly line: number;
}

export interface Decision {
  readonly id: string;
  readonly url: string;
  readonly offset?: number;
  readonly line?: number;
}
export interface TrackingEntry {
  readonly issues?: readonly number[];
  readonly decisions?: readonly Decision[];
  readonly notes?: string;
}
export type Tracking = Readonly<Record<string, Readonly<Record<string, TrackingEntry>>>>;

export interface SpecEntry {
  readonly key: string;
  readonly spec: string;
  readonly pkg?: string;
  readonly subpath?: string;
  readonly partOf?: string;
}

export interface Row {
  readonly name: string;
  readonly status: RowStatus;
  readonly spec?: ExportInfo;
  readonly main?: ExportInfo;
  readonly tracking: TrackingEntry;
}
export interface PackageReport {
  readonly entry: SpecEntry;
  readonly absent?: string;
  readonly rows: readonly Row[];
  readonly unknownTracking: readonly string[];
}

export interface UpgradeRow {
  readonly key: string;
  readonly target: string;
  readonly replacement: string;
  readonly introduces: readonly string[];
  readonly outcome: string;
  readonly confidence: string;
  readonly fix: string;
  readonly group: string;
  readonly anchor: string;
  readonly deviations: readonly string[];
  readonly decisions: readonly string[];
}

export interface AdoptInfo {
  readonly rules: readonly string[];
}

export interface Migration {
  readonly upgrade: readonly UpgradeRow[];
  readonly adopt: AdoptInfo;
  readonly docs: readonly ModuleDoc[];
  readonly links: Links;
}

export const NO_MIGRATION: Migration = {
  upgrade: [],
  adopt: { rules: [] },
  docs: [],
  links: new Map(),
};

export const SPECS_DIR = 'docs/specs/api-sources';
export const OUT_DIR = 'docs/api-map';
export const ISSUES_URL = 'https://github.com/better-effect/effect/issues';
export const MAPPING_SOURCE = 'packages/lint/src/mapping.ts';
export const CATALOGUE_SOURCE = 'packages/lint/src/catalogue.ts';
export const GUIDE_PATH = '../migration/effect-to-better-effect.md';
export const ADOPT_ISSUES: readonly number[] = [320, 321, 369, 397];

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const byName = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;
