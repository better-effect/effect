import { causeOf, op, panic, run as runOp, settle, settleSync } from '@better-effect/core';
import type { Op, Result, RunContext, ValueOf } from '@better-effect/core';
import { check } from './check.ts';
import { runCodemod } from './codemod.ts';
import { compose } from './compose.ts';
import { applyDependencies, planDependencies } from './deps.ts';
import type { ExitCode } from './exit-codes.ts';
import { MAPPINGS_HASH_UNAVAILABLE } from './mapping-table.ts';
import { generateModules } from './generate.ts';
import { runHarness } from './harness.ts';
import type { HarnessResult } from './harness.ts';
import { generateAppLayout } from './init/app-layout.ts';
import { runInit } from './init/stage.ts';
import { runPolish } from './polish.ts';
import type { HarnessName, PolishGit, PolishHarness, PolishOutcome } from './polish.ts';
import type { Ports } from './ports.ts';
import { preflight } from './preflight.ts';
import { buildReport, writeReport } from './report.ts';
import { repairLoop } from './repair.ts';
import type { ImportStyle } from './types.ts';
import { abortableRun, recordAbort } from './upgrade/abort.ts';
import { failRun, runPipeline } from './upgrade/pipeline.ts';
import { checkSignal, newRun } from './upgrade/run.ts';
import type { Run } from './upgrade/run.ts';
import { removeDetached } from './worktree.ts';

export type AirlockTransientSemantics = 'preserve' | 'enable';

export type TimeoutSemantics = 'wait-for-cleanup' | 'deadline';

export type Promised<F extends (...args: never[]) => Op<unknown>> = (
  ...args: Parameters<F>
) => Promise<ValueOf<ReturnType<F>>>;

export interface UpgradeStages {
  readonly preflight: Promised<typeof preflight>;
  readonly init: Promised<typeof runInit>;
  readonly appLayout: Promised<typeof generateAppLayout>;
  readonly codemod: Promised<typeof runCodemod>;
  readonly compose: Promised<typeof compose>;
  readonly generate: typeof generateModules;
  readonly planDependencies: typeof planDependencies;
  readonly applyDependencies: Promised<typeof applyDependencies>;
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
  appLayout: Object.freeze(promised(generateAppLayout)),
  codemod: Object.freeze(promised(runCodemod)),
  compose: Object.freeze(promised(compose)),
  generate: generateModules,
  planDependencies,
  applyDependencies: Object.freeze(promised(applyDependencies)),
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
  readonly plan?: 'text' | 'json';
  readonly polish?: UpgradePolish;
  readonly polishUnavailable?: string;
  readonly stages?: Partial<UpgradeStages>;
}

export type ParsedUpgradeArgs =
  | {
      readonly kind: 'ok';
      readonly options: Omit<
        UpgradeOptions,
        'cwd' | 'stages' | 'nodeVersion' | 'polish' | 'polishUnavailable'
      > & { readonly polishHarness?: 'auto' | HarnessName };
    }
  | { readonly kind: 'invalid'; readonly message: string };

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

const pipedOrFailed = (run: Run, signal: AbortSignal | undefined): Op<ExitCode> =>
  op('pipedOrFailed')(async (ctx): Promise<ExitCode> => {
    const piped = await ctx.use(settle(runPipeline(run)));
    if (piped.kind === 'aborted') return panic(piped.reason);
    if (piped.kind === 'ok') return piped.value;
    const cause = causeOf(piped);
    return signal?.aborted === true ? panic(cause) : ctx.use(failRun(run, cause));
  });

async function recordedAbort(run: Run, reason: unknown): Promise<Result<void, never>> {
  return runOp(op('recordedAbort')(async () => promised(recordAbort)(run, reason)));
}

export interface UpgradeOutcome {
  readonly exitCode: ExitCode;
  readonly failure: string | undefined;
}

export const upgradeOutcome = (
  options: UpgradeOptions,
  ports: Ports,
  context?: RunContext,
): Op<UpgradeOutcome> =>
  op('upgradeOutcome')(async (ctx): Promise<UpgradeOutcome> => {
    const signal = context?.signal;
    checkSignal(signal);
    const started = newRun(options, ports, { ...DEFAULT_STAGES, ...options.stages }, context);
    const run = signal === undefined ? started : abortableRun(started, signal);
    const finished = await ctx.use(settle(pipedOrFailed(run, signal)));
    if (run.before !== undefined) await removeDetached(run.cwd, run.before.root, ports);
    const live = settleSync(() => {
      checkSignal(signal);
    });
    if (live.kind !== 'ok') {
      const reason = causeOf(live);
      await recordedAbort(run, reason);
      return panic(reason);
    }
    return finished.kind === 'ok'
      ? { exitCode: finished.value, failure: run.failure }
      : panic(causeOf(finished));
  });

export const upgrade = (
  options: UpgradeOptions,
  ports: Ports,
  context?: RunContext,
): Op<ExitCode> =>
  op('upgrade')(async (ctx): Promise<ExitCode> => {
    const signal = context?.signal;
    checkSignal(signal);
    const started = newRun(options, ports, { ...DEFAULT_STAGES, ...options.stages }, context);
    const run = signal === undefined ? started : abortableRun(started, signal);
    const finished = await ctx.use(settle(pipedOrFailed(run, signal)));
    if (run.before !== undefined) await removeDetached(run.cwd, run.before.root, ports);
    const live = settleSync(() => {
      checkSignal(signal);
    });
    if (live.kind !== 'ok') {
      const reason = causeOf(live);
      await recordedAbort(run, reason);
      return panic(reason);
    }
    return finished.kind === 'ok' ? finished.value : panic(causeOf(finished));
  });
