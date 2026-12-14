import { notImplemented } from '@better-effect/kernel';

import type { Op, RunContext, ValueOf } from '@better-effect/core';

import { check } from './check.ts';
import type { runCodemod } from './codemod.ts';
import type { compose } from './compose.ts';
import type { applyDependencies } from './deps.ts';
import { planDependencies } from './deps.ts';
import type { ExitCode } from './exit-codes.ts';
import { MAPPINGS_HASH_UNAVAILABLE } from './mapping-table.ts';
import { generateModules } from './generate.ts';
import type { runHarness } from './harness.ts';
import type { HarnessResult } from './harness.ts';
import { runInit } from './init/stage.ts';
import { runPolish } from './polish.ts';
import type { HarnessName, PolishGit, PolishHarness, PolishOutcome } from './polish.ts';
import type { Ports } from './ports.ts';
import type { preflight } from './preflight.ts';
import type { writeReport } from './report.ts';
import { buildReport } from './report.ts';
import type { repairLoop } from './repair.ts';
import type { ImportStyle } from './types.ts';

export type AirlockTransientSemantics = 'preserve' | 'enable';

export type TimeoutSemantics = 'wait-for-cleanup' | 'deadline';

export type Promised<F extends (...args: never[]) => Op<unknown>> = (
  ...args: Parameters<F>
) => Promise<ValueOf<ReturnType<F>>>;

export interface UpgradeStages {
  readonly preflight: Promised<typeof preflight>;
  readonly init: typeof runInit;
  readonly codemod: Promised<typeof runCodemod>;
  readonly compose: Promised<typeof compose>;
  readonly generate: typeof generateModules;
  readonly planDependencies: typeof planDependencies;
  readonly applyDependencies: Promised<typeof applyDependencies>;
  readonly repair: Promised<typeof repairLoop>;
  readonly check: typeof check;
  readonly polish: typeof runPolish;
  readonly harness: Promised<typeof runHarness>;
  readonly buildReport: typeof buildReport;
  readonly writeReport: Promised<typeof writeReport>;
}

export const DEFAULT_STAGES: UpgradeStages = Object.freeze({
  preflight: notImplemented,
  init: runInit,
  codemod: notImplemented,
  compose: notImplemented,
  generate: generateModules,
  planDependencies,
  applyDependencies: notImplemented,
  repair: notImplemented,
  check,
  polish: runPolish,
  harness: notImplemented,
  buildReport,
  writeReport: notImplemented,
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

export const upgrade: (
  options: UpgradeOptions,
  ports: Ports,
  context?: RunContext,
) => Promise<ExitCode> = notImplemented;
