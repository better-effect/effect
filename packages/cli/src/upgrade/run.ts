import { NamedError, op } from '@better-effect/core';
import type { Op, RunOptions } from '@better-effect/core';
import { join } from 'node:path';
import { writeAtomic } from '../atomic-write.ts';
import { EXIT_PRIORITY, ExitCode } from '../exit-codes.ts';
import type { HarnessResult } from '../harness.ts';
import type { PolishOutcome } from '../polish.ts';
import type { Ports } from '../ports.ts';
import type { BeforeWorktree } from '../worktree.ts';
import { portableOf } from './portable.ts';
import type { Portable } from './portable.ts';
import type { UpgradeOptions, UpgradeRecord, UpgradeStages } from '../upgrade.ts';

export function wallNow(context: RunOptions | undefined): number {
  return context?.clock?.now() ?? Date.now();
}

export const CLI_VERSION = '0.1.0-alpha.0';

export function exitCodeOf(results: readonly ExitCode[]): ExitCode {
  return EXIT_PRIORITY.find((code) => results.includes(code)) ?? ExitCode.OK;
}

export class StageFailure extends NamedError('StageFailure')<{ readonly message: string }> {}

const STAGE_FAILURE_EXIT: Readonly<Record<StageFailure['name'], ExitCode>> = Object.freeze({
  StageFailure: ExitCode.INTERNAL,
});

export function stageFailureExit(failure: StageFailure): ExitCode {
  return STAGE_FAILURE_EXIT[failure.name];
}

export interface Run {
  readonly options: UpgradeOptions;
  readonly ports: Ports;
  readonly context?: RunOptions | undefined;
  readonly stages: UpgradeStages;
  readonly cwd: string;
  readonly reportRoot: string;
  readonly startedAt: number;
  readonly ran: string[];
  readonly notes: string[];
  readonly results: ExitCode[];
  readonly changed: Set<string>;
  node: UpgradeRecord['node'];
  harness?: HarnessResult;
  polished?: PolishOutcome;
  before?: BeforeWorktree;
}

export function newRun(
  options: UpgradeOptions,
  ports: Ports,
  stages: UpgradeStages,
  context?: RunOptions,
): Run {
  return {
    options,
    ports,
    context,
    stages,
    cwd: options.cwd,
    reportRoot: join(options.cwd, options.reportDir),
    startedAt: wallNow(context),
    ran: [],
    notes: options.polishUnavailable === undefined ? [] : [options.polishUnavailable],
    results: [],
    changed: new Set<string>(),
    node: {
      version: options.nodeVersion ?? process.version,
      mismatch: false,
      allowed: false,
    },
  };
}

export function recordNode(run: Run, node: Run['node']): void {
  run.node = node;
}

export function recordPolished(run: Run, polished: PolishOutcome): void {
  run.polished = polished;
}

export function recordHarness(run: Run, harness: HarnessResult): void {
  run.harness = harness;
}

export function recordBefore(run: Run, before: BeforeWorktree): void {
  run.before = before;
}

export const portableFor = (run: Run): Op<Portable> =>
  op('portableFor')(async (ctx): Promise<Portable> =>
    ctx.use(portableOf(run.cwd, run.ports, run.before)),
  );

export const writeRecord = (run: Run, code: ExitCode): Op<void> =>
  op('writeRecord')(async (ctx): Promise<void> => {
    const filesRewritten = run.changed.size > 0 && code !== ExitCode.OK;
    if (filesRewritten) {
      run.notes.push(
        'Source files were rewritten and kept. To return to the original tree run `git restore .` and `git clean -fd` (or `git checkout .`).',
      );
    }
    const record: UpgradeRecord = {
      exitCode: code,
      stages: run.ran,
      node: run.node,
      filesRewritten,
      notes: run.notes,
      ...(run.harness === undefined ? {} : { harness: run.harness }),
      ...(run.polished === undefined ? {} : { polish: run.polished.result }),
    };
    const portable = await ctx.use(portableFor(run));
    await ctx.use(
      writeAtomic(
        run.ports,
        join(run.reportRoot, 'upgrade.json'),
        `${portable.scrubJson(JSON.stringify(record, null, 2))}\n`,
      ),
    );
    if (run.harness === undefined) return;
    await ctx.use(
      writeAtomic(
        run.ports,
        join(run.reportRoot, 'harness.json'),
        `${portable.scrubJson(JSON.stringify(run.harness, null, 2))}\n`,
      ),
    );
  });
