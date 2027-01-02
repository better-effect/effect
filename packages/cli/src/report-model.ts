import type { ByoKept } from './deps-types.ts';
import type { PolishResult, TestRewrite } from './polish.ts';
import type { CheckResult, IdempotentMark, ToolingChange } from './types.ts';

export type SiteOutcome = 'exact' | 'inferred' | 'defaulted' | 'fallback';

export type Confidence = 'high' | 'medium' | 'low';

export type TargetKind =
  | 'native'
  | 'better-effect'
  | 'added-package'
  | 'byo-package'
  | 'airlock'
  | 'generated'
  | 'deleted';

export const UNKNOWN_GROUP = 'unknown';

export const REPORT_DIR = 'be-migration';

export type OptionCallName = 'all' | 'wire' | 'airlock';
export type MissingOptionCounts = Readonly<Record<OptionCallName, number>>;

export interface MappingRow {
  readonly group: string;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  readonly semantics: readonly string[];
  readonly decisions: readonly string[];
  readonly target?: string;
  readonly introduces?: readonly string[];
  readonly row: { readonly id: string; readonly ref: string };
}

export interface SiteInput {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly from: { readonly module: string; readonly name: string };
  readonly to: {
    readonly kind: TargetKind;
    readonly module?: string;
    readonly name?: string;
  };
  readonly key: string;
  readonly fallback?: {
    readonly kind: 'F1' | 'F2' | 'F3';
    readonly reason: string;
  };
}

export interface SiteRecord extends Pick<SiteInput, 'line' | 'column' | 'from' | 'to'> {
  readonly id: string;
  readonly row: { readonly id: string; readonly ref: string };
  readonly group: string;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  readonly semantics: readonly string[];
  readonly decisions: readonly string[];
  readonly fallback?: {
    readonly kind: 'F1' | 'F2' | 'F3';
    readonly reason: string;
  };
}

export interface FileRecord {
  readonly file: string;
  readonly changed: boolean;
  readonly sha256Before: string;
  readonly sha256After: string;
  readonly idempotentCallsBefore?: number;
  readonly missingOptionsBefore?: MissingOptionCounts;
  readonly sites: readonly SiteRecord[];
}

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

interface ReportNotes {
  readonly repairNote?: string;
  readonly spansNote?: string;
  readonly metricsNote?: string;
}

export interface MigrationReport extends ReportNotes {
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
    readonly removed: readonly {
      readonly name: string;
      readonly version: string;
    }[];
    readonly moved?: readonly {
      readonly name: string;
      readonly from: string;
      readonly to: string;
    }[];
    readonly kept?: readonly string[];
    readonly byo?: readonly ByoKept[];
    readonly tooling?: readonly ToolingChange[];
  };
  readonly generated: {
    readonly airlocks: readonly string[];
    readonly helpers: readonly string[];
    readonly policies?: string;
  };
  readonly files: readonly FileRecord[];
  readonly check: CheckResult;
  readonly harness?: Readonly<Record<string, unknown>>;
  readonly polish?: PolishResult;
  readonly testsRewritten?: readonly TestRewrite[];
  readonly idempotentMarks: readonly IdempotentMark[];
  readonly problems: readonly string[];
  readonly exitCode: number;
}

export interface ReportParts extends ReportNotes {
  readonly tool: { readonly version: string; readonly mappingsHash: string };
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly mode: 'default' | 'byo';
  readonly configHash: string;
  readonly project: MigrationReport['project'];
  readonly files: readonly {
    readonly file: string;
    readonly sha256Before: string;
    readonly sha256After: string;
    readonly idempotentCallsBefore?: number;
    readonly missingOptionsBefore?: MissingOptionCounts;
  }[];
  readonly sites: readonly SiteInput[];
  readonly mapping: Readonly<Record<string, MappingRow>>;
  readonly dependencies: MigrationReport['dependencies'];
  readonly generated: MigrationReport['generated'];
  readonly repairRounds: number;
  readonly check: CheckResult;
  readonly harness?: Readonly<Record<string, unknown>>;
  readonly polish?: PolishResult;
  readonly testsRewritten?: readonly TestRewrite[];
  readonly idempotentMarks?: readonly IdempotentMark[];
}

export const OUTCOMES: readonly SiteOutcome[] = Object.freeze([
  'exact',
  'inferred',
  'defaulted',
  'fallback',
]);
export const CONFIDENCES: readonly Confidence[] = Object.freeze(['high', 'medium', 'low']);
export const TARGETS: readonly TargetKind[] = Object.freeze([
  'native',
  'better-effect',
  'added-package',
  'byo-package',
  'airlock',
  'generated',
  'deleted',
]);

export const compare = (a: string, b: string): number => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};
