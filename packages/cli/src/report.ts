/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from './ports.ts';
import type { CheckResult } from './types.ts';

/** How a site was decided. */
export type SiteOutcome = 'exact' | 'inferred' | 'defaulted' | 'fallback';

/** How sure we are that behaviour is preserved. */
export type Confidence = 'high' | 'medium' | 'low';

/** What a rewritten use became. */
export type TargetKind =
  | 'native'
  | 'better-effect'
  | 'added-package'
  | 'byo-package'
  | 'airlock'
  | 'generated'
  | 'deleted';

/** Group of a site whose mapping entry is missing. */
export const UNKNOWN_GROUP = 'unknown';

/** Folder (relative to the project root) that holds `report.json` and `report.md`. */
export const REPORT_DIR = 'be-migration';

/** The mapping facts the report needs per entry (a structural view of a lint mapping entry). */
export interface MappingRow {
  readonly group: string;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  readonly semantics: readonly string[];
  readonly decisions: readonly string[];
  /** Ledger row id and ref, for example `packages/effect/Effect#sleep` and `C08:10`. */
  readonly row: { readonly id: string; readonly ref: string };
}

/** One rewritten or reported use, as the codemod saw it. */
export interface SiteInput {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly from: { readonly module: string; readonly name: string };
  readonly to: { readonly kind: TargetKind; readonly module?: string; readonly name?: string };
  /** Mapping key, for example `Effect.sleep`. */
  readonly key: string;
  /** Set when the site could only be handled by a fallback. */
  readonly fallback?: { readonly kind: 'F1' | 'F2' | 'F3'; readonly reason: string };
}

/** One site of the report (migration-automatic section 5.1). */
export interface SiteRecord {
  /** `<file>:<line>:<column>`. */
  readonly id: string;
  readonly line: number;
  readonly column: number;
  readonly from: { readonly module: string; readonly name: string };
  readonly to: { readonly kind: TargetKind; readonly module?: string; readonly name?: string };
  readonly row: { readonly id: string; readonly ref: string };
  readonly group: string;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  readonly semantics: readonly string[];
  readonly decisions: readonly string[];
  readonly fallback?: { readonly kind: 'F1' | 'F2' | 'F3'; readonly reason: string };
}

/** One file of the report. */
export interface FileRecord {
  readonly file: string;
  readonly changed: boolean;
  readonly sha256Before: string;
  readonly sha256After: string;
  readonly sites: readonly SiteRecord[];
}

/** One package added to `package.json`, with the facts the report prints. */
export interface DependencyRecord {
  readonly name: string;
  readonly version: string;
  readonly licence: string;
  readonly published: string;
  readonly dev: boolean;
  readonly area: string;
  readonly sites: number;
  readonly verifiedAt: string;
  readonly effectFree: true;
}

/** The report (JSON source of the Markdown). */
export interface MigrationReport {
  readonly schemaVersion: 1;
  readonly tool: {
    readonly name: '@better-effect/cli';
    readonly version: string;
    readonly mappingsHash: string;
  };
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly mode: 'default' | 'byo';
  readonly configHash: string;
  readonly project: {
    readonly root: string;
    readonly tsconfig: string;
    readonly gitBefore: string;
    readonly gitAfter?: string;
  };
  readonly summary: {
    readonly files: number;
    readonly filesChanged: number;
    readonly sites: number;
    readonly byOutcome: Readonly<Record<SiteOutcome, number>>;
    readonly byConfidence: Readonly<Record<Confidence, number>>;
    readonly byTarget: Readonly<Record<TargetKind, number>>;
    readonly byGroup: Readonly<Record<string, number>>;
    readonly semantics: Readonly<Record<string, number>>;
    readonly repairRounds: number;
  };
  readonly dependencies: {
    readonly added: readonly DependencyRecord[];
    readonly removed: readonly { readonly name: string; readonly version: string }[];
  };
  readonly generated: {
    readonly airlocks: readonly string[];
    readonly helpers: readonly string[];
    readonly policies?: string;
  };
  readonly files: readonly FileRecord[];
  readonly check: CheckResult;
  /** The harness result (shape owned by the bench stages), when the harness ran. */
  readonly harness?: Readonly<Record<string, unknown>>;
  /** Faults of the report itself (a site without a mapping entry, a missing field); empty when valid. */
  readonly problems: readonly string[];
  /** 7 when `problems` is not empty, else the check's exit code. */
  readonly exitCode: number;
}

/** Everything the stages hand over. */
export interface ReportParts {
  readonly tool: { readonly version: string; readonly mappingsHash: string };
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly mode: 'default' | 'byo';
  readonly configHash: string;
  readonly project: MigrationReport['project'];
  /** Every scanned file with its hashes. */
  readonly files: readonly {
    readonly file: string;
    readonly sha256Before: string;
    readonly sha256After: string;
  }[];
  readonly sites: readonly SiteInput[];
  /** Mapping facts by key. */
  readonly mapping: Readonly<Record<string, MappingRow>>;
  readonly dependencies: MigrationReport['dependencies'];
  readonly generated: MigrationReport['generated'];
  readonly repairRounds: number;
  readonly check: CheckResult;
  readonly harness?: Readonly<Record<string, unknown>>;
}

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Builds the report: sites joined with their mapping rows, sorted by file, line, column; counts filled. */
export function buildReport(_parts: ReportParts): MigrationReport {
  return notImplemented();
}

/** Lists the faults of a report (empty when valid): a site without row id, group or confidence, a count that does not add up. */
export function validateReport(_report: MigrationReport): readonly string[] {
  return notImplemented();
}

/** Renders the Markdown from the report only. */
export function renderMarkdown(_report: MigrationReport): string {
  return notImplemented();
}

/** Writes `be-migration/report.json` and `be-migration/report.md` below `dir`; resolves with the two paths. */
export function writeReport(
  _dir: string,
  _report: MigrationReport,
  _ports: Ports,
): Promise<{ readonly json: string; readonly markdown: string }> {
  return notImplemented();
}
