import { NamedError } from '@better-effect/core';
import type { NamedErrorConstructor } from '@better-effect/core';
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

export const CLI_VERSION = '0.1.0-alpha.0';

export function exitCodeOf(results: readonly ExitCode[]): ExitCode {
  return EXIT_PRIORITY.find((code) => results.includes(code)) ?? ExitCode.OK;
}

const StageFailureBase: NamedErrorConstructor<'StageFailure'> = Object.freeze(
  NamedError('StageFailure'),
);

export class StageFailure extends StageFailureBase<{ readonly message: string }> {}

const STAGE_FAILURE_EXIT: Readonly<Record<StageFailure['name'], ExitCode>> = Object.freeze({
  StageFailure: ExitCode.INTERNAL,
});

export function stageFailureExit(failure: StageFailure): ExitCode {
  return STAGE_FAILURE_EXIT[failure.name];
}

export interface Run {
  readonly options: UpgradeOptions;
  readonly ports: Ports;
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

export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function newRun(options: UpgradeOptions, ports: Ports, stages: UpgradeStages): Run {
  return {
    options,
    ports,
    stages,
    cwd: options.cwd,
    reportRoot: join(options.cwd, options.reportDir),
    startedAt: ports.clock.nowMs(),
    ran: [],
    notes: [],
    results: [],
    changed: new Set<string>(),
    node: {
      version: options.nodeVersion ?? process.version,
      mismatch: false,
      allowed: false,
    },
  };
}

export async function portableFor(run: Run): Promise<Portable> {
  return portableOf(run.cwd, run.ports, run.before);
}

export async function writeRecord(run: Run, code: ExitCode): Promise<void> {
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
  const portable = await portableFor(run);
  await writeAtomic(
    run.ports,
    join(run.reportRoot, 'upgrade.json'),
    `${JSON.stringify(portable.scrub(record), null, 2)}\n`,
  );
}
