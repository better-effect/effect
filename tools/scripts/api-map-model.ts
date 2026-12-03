/** The vocabulary of the API-map generator: what every module of it shares. */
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
  /** Declaration site: workspace-relative file and 1-based line. */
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

/** A spec file and the package entry it describes; `pkg` is undefined when no package exists yet. */
export interface SpecEntry {
  readonly key: string;
  readonly spec: string;
  readonly pkg?: string;
  readonly subpath?: string;
  /**
   * Key of the spec that covers the whole package entry; names on main that this spec does not
   * list are counted on that page.
   */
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
  /** Why nothing is compared although a package is named (missing package or subpath not in "exports"). */
  readonly absent?: string;
  readonly rows: readonly Row[];
  readonly unknownTracking: readonly string[];
}

/** One Effect API and what the upgrade writes for it (structurally the lint plugin's `MappingEntry`). */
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

/** What the adopt path (plain TypeScript to better-effect) has today: rules of the adopt preset in the lint catalogue. */
export interface AdoptInfo {
  readonly rules: readonly string[];
}

/** Migration data: upgrade rows (Effect to better-effect) and the adopt preset. */
export interface Migration {
  readonly upgrade: readonly UpgradeRow[];
  readonly adopt: AdoptInfo;
  /** Modules of the conversion bundles: every Effect export and its replacement text. */
  readonly docs: readonly ModuleDoc[];
  /** Effect exports per better-effect export; built by `generate` from `docs` and the export lists. */
  readonly links: Links;
}

export const NO_MIGRATION: Migration = {
  upgrade: [],
  adopt: { rules: [] },
  docs: [],
  links: new Map(),
};

export const SPECS_DIR = 'docs/architecture/specs/api-sources';
export const OUT_DIR = 'docs/api-map';
export const ISSUES_URL = 'https://github.com/better-effect/effect/issues';
export const MAPPING_SOURCE = 'packages/lint/src/mapping.ts';
export const CATALOGUE_SOURCE = 'packages/lint/src/catalogue.ts';
export const GUIDE_PATH = '../migration/effect-to-better-effect.md';
/** Adopt issues: the preset, the command, the release eval. */
export const ADOPT_ISSUES: readonly number[] = [320, 321, 369, 397];

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Order of two names by their code units, so a page never depends on the locale. */
export const byName = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;
