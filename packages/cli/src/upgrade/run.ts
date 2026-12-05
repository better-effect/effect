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

/** Version of this CLI as written into reports. */
export const CLI_VERSION = '0.1.0-alpha.0';

/** The exit code for a set of stage outcomes: the first of 7, 2, 6, 3, 1, 4, 5, 0 that occurs. */
export function exitCodeOf(results: readonly ExitCode[]): ExitCode {
  return EXIT_PRIORITY.find((code) => results.includes(code)) ?? ExitCode.OK;
}

/** A stage failure that ends the pipeline with its own exit code. */
export class StageFailure extends Error {
  readonly exitCode: ExitCode;

  constructor(exitCode: ExitCode, message: string) {
    super(message);
    this.name = 'StageFailure';
    this.exitCode = exitCode;
  }
}

/** The state one `upgrade` run carries from stage to stage. */
export interface Run {
  readonly options: UpgradeOptions;
  readonly ports: Ports;
  readonly stages: UpgradeStages;
  readonly cwd: string;
  readonly reportRoot: string;
  readonly startedAt: number;
  /** Stage names in the order they ran. */
  readonly ran: string[];
  readonly notes: string[];
  /** Exit codes the stages reported (the run exits with the first of the priority list). */
  readonly results: ExitCode[];
  /** Files the stages changed, relative to `cwd`. */
  readonly changed: Set<string>;
  node: UpgradeRecord['node'];
  harness?: HarnessResult;
  polished?: PolishOutcome;
  before?: BeforeWorktree;
  failure?: string;
}

export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Starts a run: empty stage log, no changed files, the node version still unchecked. */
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

/** How this run's written files name the project (T-1418): relative to the git root, and with no absolute path of this machine. */
export function portableFor(run: Run): Promise<Portable> {
  return portableOf(run.cwd, run.ports, run.before);
}

/** Writes `<reportDir>/upgrade.json`. */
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
