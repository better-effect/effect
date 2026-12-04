import { check } from './check.ts';
import { runCodemod } from './codemod.ts';
import { compose } from './compose.ts';
import { applyDependencies, planDependencies } from './deps.ts';
import type { ExitCode } from './exit-codes.ts';
import { MAPPINGS_HASH_UNAVAILABLE } from './mapping-table.ts';
import { generateModules } from './generate.ts';
import { runHarness } from './harness.ts';
import type { HarnessResult } from './harness.ts';
import { runPolish } from './polish.ts';
import type { PolishGit, PolishHarness, PolishOutcome } from './polish.ts';
import type { Ports } from './ports.ts';
import { preflight } from './preflight.ts';
import { buildReport, writeReport } from './report.ts';
import { repairLoop } from './repair.ts';
import type { ImportStyle } from './types.ts';
import { failRun, runPipeline } from './upgrade/pipeline.ts';
import { newRun } from './upgrade/run.ts';
import { removeWorktree } from './worktree.ts';

/** How migrated airlocks retry (`--semantics airlockTransient=...`): `preserve` writes `retryOnError: false`, `enable` leaves it out, so flagged classes retry. */
export type AirlockTransientSemantics = 'preserve' | 'enable';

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
  readonly polish: typeof runPolish;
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
  polish: runPolish,
  harness: runHarness,
  buildReport,
  writeReport,
};

/** Polish loop settings of `upgrade`; absent means the loop is off. */
export interface UpgradePolish {
  readonly harness: PolishHarness;
  readonly maxRounds?: number;
  readonly git?: PolishGit;
  readonly markedTests?: ReadonlySet<string>;
}

/** Options of `better-effect upgrade` (flags of the task, already parsed). */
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
  /** `--semantics airlockTransient=...`. */
  readonly airlockTransient?: AirlockTransientSemantics;
  /** `--import-style`. */
  readonly importStyle: ImportStyle;
  /** `--allow-node-mismatch`. */
  readonly allowNodeMismatch: boolean;
  /** Node version to test against `engines.node` (`process.version` when absent). */
  readonly nodeVersion?: string;
  /** The optional harness polish loop (off when absent). */
  readonly polish?: UpgradePolish;
  /** Stages to use instead of `DEFAULT_STAGES` (partial overrides). */
  readonly stages?: Partial<UpgradeStages>;
  readonly plan?: 'text' | 'json';
}

export interface UpgradeOutcome {
  readonly exitCode: ExitCode;
  readonly failure: string | undefined;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- RED stub, GREEN of #296 implements it
export function upgradeOutcome(_options: UpgradeOptions, _ports: Ports): Promise<UpgradeOutcome> {
  throw new Error('not implemented');
}

/** Result of reading the arguments of `better-effect upgrade`. */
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
  /** The polish loop result; absent when the loop did not run. */
  readonly polish?: PolishOutcome['result'];
}

export { MAPPINGS_HASH_UNAVAILABLE };
export { parseUpgradeArgs } from './upgrade/args.ts';
export { CLI_VERSION, exitCodeOf } from './upgrade/run.ts';

/** Runs the pipeline preflight, before worktree, codemod, compose, generate, deps, repair, check, harness, report; resolves with the exit code and never throws for a stage failure (that is 7). */
export async function upgrade(options: UpgradeOptions, ports: Ports): Promise<ExitCode> {
  const run = newRun(options, ports, { ...DEFAULT_STAGES, ...options.stages });
  try {
    return await runPipeline(run);
  } catch (cause) {
    return await failRun(run, cause);
  } finally {
    if (run.before !== undefined) await removeWorktree(run.cwd, run.before.root, ports);
  }
}
