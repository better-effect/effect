/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import { check } from './check.ts';
import { runCodemod } from './codemod.ts';
import { compose } from './compose.ts';
import { applyDependencies, planDependencies } from './deps.ts';
import type { ExitCode } from './exit-codes.ts';
import { generateModules } from './generate.ts';
import { runHarness } from './harness.ts';
import type { HarnessResult } from './harness.ts';
import type { Ports } from './ports.ts';
import { preflight } from './preflight.ts';
import { buildReport, writeReport } from './report.ts';
import { repairLoop } from './repair.ts';
import type { ImportStyle } from './types.ts';

/** How `timeout` semantics are migrated (`--semantics timeout=...`). */
export type TimeoutSemantics = 'wait-for-cleanup' | 'deadline';

/** The pipeline stages; `upgrade` calls them in this order and tests replace them with fakes. */
export interface UpgradeStages {
  readonly preflight: typeof preflight;
  readonly codemod: typeof runCodemod;
  readonly compose: typeof compose;
  readonly generate: typeof generateModules;
  readonly planDependencies: typeof planDependencies;
  readonly applyDependencies: typeof applyDependencies;
  readonly repair: typeof repairLoop;
  readonly check: typeof check;
  readonly harness: typeof runHarness;
  readonly buildReport: typeof buildReport;
  readonly writeReport: typeof writeReport;
}

/** The real stages. */
export const DEFAULT_STAGES: UpgradeStages = {
  preflight,
  codemod: runCodemod,
  compose,
  generate: generateModules,
  planDependencies,
  applyDependencies,
  repair: repairLoop,
  check,
  harness: runHarness,
  buildReport,
  writeReport,
};

/** Options of `be upgrade` (flags of the task, already parsed). */
export interface UpgradeOptions {
  /** Absolute project root (the working tree is the after side). */
  readonly cwd: string;
  /** `--only <glob>`. */
  readonly only?: string;
  /** `--deps-from <tarball-dir>`: install better-effect packages from local tarballs. */
  readonly depsFrom?: string;
  /** `--no-install`. */
  readonly install: boolean;
  /** False for `--no-bench`: no worktree, no harness, `harness` stays absent from the report. */
  readonly bench: boolean;
  /** `--gate`. */
  readonly gate: boolean;
  /** `--report-dir <dir>`, relative to `cwd` (default `be-migration`). */
  readonly reportDir: string;
  /** `--semantics timeout=...`. */
  readonly timeout: TimeoutSemantics;
  /** `--import-style`. */
  readonly importStyle: ImportStyle;
  /** `--allow-node-mismatch`. */
  readonly allowNodeMismatch: boolean;
  /** Node version to test against `engines.node` (`process.version` when absent). */
  readonly nodeVersion?: string;
  /** Stages to use instead of `DEFAULT_STAGES` (partial overrides). */
  readonly stages?: Partial<UpgradeStages>;
}

/** Result of reading the arguments of `be upgrade`. */
export type ParsedUpgradeArgs =
  | { readonly ok: true; readonly options: Omit<UpgradeOptions, 'cwd' | 'stages' | 'nodeVersion'> }
  | { readonly ok: false; readonly message: string };

/** `<reportDir>/upgrade.json`: what this run did that the migration report has no field for. */
export interface UpgradeRecord {
  readonly exitCode: number;
  /** Stage names in the order they ran. */
  readonly stages: readonly string[];
  readonly node: {
    readonly version: string;
    readonly engines?: string;
    readonly mismatch: boolean;
    readonly allowed: boolean;
  };
  /** True when the source files were rewritten and kept although the run did not exit 0. */
  readonly filesRewritten: boolean;
  /** Plain-language notes, for example how to restore the tree with git after exit 3. */
  readonly notes: readonly string[];
  /** The harness result; absent with `--no-bench`. */
  readonly harness?: HarnessResult;
}

/** Reads `--only`, `--deps-from`, `--no-install`, `--no-bench`, `--gate`, `--report-dir`, `--semantics`, `--import-style`, `--allow-node-mismatch`; an unknown flag, a missing value or a bad enum is a usage error. */
export function parseUpgradeArgs(_args: readonly string[]): ParsedUpgradeArgs {
  return notImplemented();
}

/** The exit code for a set of stage outcomes: the first of 7, 2, 6, 3, 1, 4, 5, 0 that occurs. */
export function exitCodeOf(_results: readonly ExitCode[]): ExitCode {
  return notImplemented();
}

/** Runs the pipeline preflight, before worktree, codemod, compose, generate, deps, repair, check, harness, report; resolves with the exit code and never throws for a stage failure (that is 7). */
export function upgrade(_options: UpgradeOptions, _ports: Ports): Promise<ExitCode> {
  return notImplemented();
}

function notImplemented(): never {
  throw new Error('not implemented');
}
