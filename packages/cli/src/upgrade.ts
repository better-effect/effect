import { causeOf, op, panic, run as runOp } from '@better-effect/core';
import type { Op, RunContext, ValueOf } from '@better-effect/core';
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
import { applyLintConfig } from './lint-config/index.ts';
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

export type Promised<F extends (...args: never[]) => Op<unknown>> = (
  ...args: Parameters<F>
) => Promise<ValueOf<ReturnType<F>>>;

export interface UpgradeStages {
  readonly preflight: Promised<typeof preflight>;
  readonly init: Promised<typeof runInit>;
  readonly codemod: Promised<typeof runCodemod>;
  readonly compose: Promised<typeof compose>;
  readonly generate: typeof generateModules;
  readonly planDependencies: typeof planDependencies;
  readonly applyDependencies: Promised<typeof applyDependencies>;
  readonly lintConfig: Promised<typeof applyLintConfig>;
  readonly repair: Promised<typeof repairLoop>;
  readonly check: Promised<typeof check>;
  readonly polish: Promised<typeof runPolish>;
  readonly harness: Promised<typeof runHarness>;
  readonly buildReport: typeof buildReport;
  readonly writeReport: Promised<typeof writeReport>;
}

const promised =
  <Args extends readonly unknown[], Value>(build: (...args: Args) => Op<Value>) =>
  async (...args: Args): Promise<Value> => {
    const result = await runOp(build(...args));
    return result.kind === 'ok' ? result.value : panic(causeOf(result));
  };

export const DEFAULT_STAGES: UpgradeStages = Object.freeze({
  preflight: Object.freeze(promised(preflight)),
  init: Object.freeze(promised(runInit)),
  codemod: Object.freeze(promised(runCodemod)),
  compose: Object.freeze(promised(compose)),
  generate: generateModules,
  planDependencies,
  applyDependencies: Object.freeze(promised(applyDependencies)),
  lintConfig: Object.freeze(promised(applyLintConfig)),
  repair: Object.freeze(promised(repairLoop)),
  check: Object.freeze(promised(check)),
  polish: Object.freeze(promised(runPolish)),
  harness: Object.freeze(promised(runHarness)),
  buildReport,
  writeReport: Object.freeze(promised(writeReport)),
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
  readonly reportDir: string;
  readonly timeout: TimeoutSemantics;
  readonly airlockTransient?: AirlockTransientSemantics;
  readonly importStyle: ImportStyle;
  readonly allowNodeMismatch: boolean;
  readonly nodeVersion?: string;
  readonly polish?: UpgradePolish;
  readonly polishUnavailable?: string;
  readonly stages?: Partial<UpgradeStages>;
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

export const upgrade = (
  options: UpgradeOptions,
  ports: Ports,
  context?: RunContext,
): Op<ExitCode> =>
  op('upgrade')(async (ctx): Promise<ExitCode> => {
    const run = newRun(options, ports, { ...DEFAULT_STAGES, ...options.stages }, context);
    const finished = await attempt(async () => ctx.use(runPipeline(run)));
    const code =
      finished.kind === 'ok' ? finished.value : await ctx.use(failRun(run, causeOf(finished)));
    if (run.before !== undefined) await ctx.use(removeWorktree(run.cwd, run.before.root, ports));
    return code;
  });
