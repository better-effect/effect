import { causeOf } from '@better-effect/core';
import { attempt } from './airlocks/attempt.ts';
import { check } from './check.ts';
import { runCodemod } from './codemod.ts';
import { compose } from './compose.ts';
import { applyDependencies, planDependencies } from './deps.ts';
import type { ExitCode } from './exit-codes.ts';
import { MAPPINGS_HASH_UNAVAILABLE } from './mapping-table.ts';
import { generateModules } from './generate.ts';
import { runHarness } from './harness.ts';
import type { HarnessResult } from './harness.ts';
import { runInit } from './init/stage.ts';
import { runPolish } from './polish.ts';
import type { HarnessName, PolishGit, PolishHarness, PolishOutcome } from './polish.ts';
import type { Ports } from './ports.ts';
import { preflight } from './preflight.ts';
import { buildReport, writeReport } from './report.ts';
import { repairLoop } from './repair.ts';
import type { ImportStyle } from './types.ts';
import { failRun, runPipeline } from './upgrade/pipeline.ts';
import { newRun } from './upgrade/run.ts';
import { removeWorktree } from './worktree.ts';

export type AirlockTransientSemantics = 'preserve' | 'enable';

export type TimeoutSemantics = 'wait-for-cleanup' | 'deadline';

export interface UpgradeStages {
  readonly preflight: typeof preflight;
  readonly init: typeof runInit;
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

export const DEFAULT_STAGES: UpgradeStages = Object.freeze({
  preflight,
  init: runInit,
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
});

export interface UpgradePolish {
  readonly harness: PolishHarness;
  readonly git?: PolishGit;
  readonly markedTests?: ReadonlySet<string>;
}

export interface UpgradeOptions {
  readonly cwd: string;
  readonly only?: string;
  readonly depsFrom?: string;
  readonly install: boolean;
  readonly bench: boolean;
  readonly gate: boolean;
  readonly reportDir: string;
  readonly timeout: TimeoutSemantics;
  readonly airlockTransient?: AirlockTransientSemantics;
  readonly importStyle: ImportStyle;
  readonly allowNodeMismatch: boolean;
  readonly nodeVersion?: string;
  readonly polish?: UpgradePolish;
  readonly polishUnavailable?: string;
  readonly stages?: Partial<UpgradeStages>;
  readonly plan?: 'text' | 'json';
}

export interface UpgradeOutcome {
  readonly exitCode: ExitCode;
  readonly failure: string | undefined;
}

export type ParsedUpgradeArgs =
  | {
      readonly ok: true;
      readonly options: Omit<
        UpgradeOptions,
        'cwd' | 'stages' | 'nodeVersion' | 'polish' | 'polishUnavailable'
      > & { readonly polishHarness?: 'auto' | HarnessName };
    }
  | { readonly ok: false; readonly message: string };

export interface UpgradeRecord {
  readonly exitCode: number;
  readonly stages: readonly string[];
  readonly node: {
    readonly version: string;
    readonly engines?: string;
    readonly mismatch: boolean;
    readonly allowed: boolean;
  };
  readonly filesRewritten: boolean;
  readonly notes: readonly string[];
  readonly harness?: HarnessResult;
  readonly polish?: PolishOutcome['result'];
}

export { MAPPINGS_HASH_UNAVAILABLE };
export { parseUpgradeArgs } from './upgrade/args.ts';
export { CLI_VERSION, exitCodeOf } from './upgrade/run.ts';

export async function upgradeOutcome(
  options: UpgradeOptions,
  ports: Ports,
): Promise<UpgradeOutcome> {
  const run = newRun(options, ports, { ...DEFAULT_STAGES, ...options.stages });
  const finished = await attempt(async () => runPipeline(run));
  const code = finished.kind === 'ok' ? finished.value : await failRun(run, causeOf(finished));
  if (run.before !== undefined) await removeWorktree(run.cwd, run.before.root, ports);
  return { exitCode: code, failure: run.failure };
}

export async function upgrade(options: UpgradeOptions, ports: Ports): Promise<ExitCode> {
  const { exitCode } = await upgradeOutcome(options, ports);
  return exitCode;
}
