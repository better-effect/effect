import { NamedError, op, panic } from '@better-effect/core';
import type { Op, RunContext } from '@better-effect/core';
import { join } from 'node:path';
import { writeAtomic } from '../atomic-write.ts';
import { EXIT_PRIORITY, ExitCode } from '../exit-codes.ts';
import type { HarnessResult } from '../harness.ts';
import type { PolishOutcome } from '../polish.ts';
import type { Ports } from '../ports.ts';
import type { BeforeWorktree } from '../worktree.ts';
import { portablePathsOf } from './portable-paths.ts';
import type { PortablePaths } from './portable-paths.ts';
import type { UpgradeOptions, UpgradeRecord, UpgradeStages } from '../upgrade.ts';

export function wallNow(context: RunContext | undefined): number {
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
  readonly context?: RunContext | undefined;
  readonly stages: UpgradeStages;
  readonly cwd: string;
  readonly reportRoot: string;
  readonly startedAt: number;
  readonly ran: string[];
  readonly notes: string[];
  readonly results: ExitCode[];
  readonly changed: Set<string>;
  readonly cleanup: Ports;
  readonly signal: AbortSignal | undefined;
  readonly committed: Set<string>;
  commit: 'none' | 'pending';
  startSha: string;
  node: UpgradeRecord['node'];
  harness?: HarnessResult;
  entryError?: string;
  polished?: PolishOutcome;
  before?: BeforeWorktree;
  failure?: string;
}

export function newRun(
  options: UpgradeOptions,
  ports: Ports,
  stages: UpgradeStages,
  context?: RunContext,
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
    cleanup: ports,
    signal: undefined,
    committed: new Set<string>(),
    commit: 'none',
    startSha: '',
    node: {
      version: options.nodeVersion ?? process.version,
      mismatch: false,
      allowed: false,
    },
  };
}

export function checkSignal(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) panic(signal.reason);
}

export function beginStage(run: Run, name: string): void {
  checkSignal(run.signal);
  run.ran.push(name);
}

export function recordStart(run: Run, sha: string): void {
  run.startSha = sha;
}

export function recordFailure(run: Run, message: string): void {
  run.failure ??= message;
}

export function recordCommitPending(run: Run): void {
  run.commit = 'pending';
}

export function recordCommitted(run: Run, files: readonly string[]): void {
  for (const file of files) run.committed.add(file);
  run.commit = 'none';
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

export function recordEntryError(run: Run, message: string): void {
  run.entryError = message;
}

export function recordBefore(run: Run, before: BeforeWorktree): void {
  run.before = before;
}

export const portableFor = (run: Run): Op<PortablePaths> =>
  op('portableFor')(async (ctx): Promise<PortablePaths> =>
    ctx.use(portablePathsOf(run.cwd, run.ports, run.before)),
  );

const RESTORE_NOTE =
  'Source files were rewritten and kept. To return to the original tree run `git restore .` and `git clean -fd` (or `git checkout .`).';

export const writeRecord = (
  run: Run,
  code: ExitCode,
  filesRewritten: boolean = run.changed.size > 0 && code !== ExitCode.OK,
): Op<void> =>
  op('writeRecord')(async (ctx): Promise<void> => {
    if (filesRewritten && !run.notes.includes(RESTORE_NOTE)) run.notes.push(RESTORE_NOTE);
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
        `${portable.scrubJSON(JSON.stringify(record, null, 2))}\n`,
      ),
    );
    if (run.harness === undefined) return;
    await ctx.use(
      writeAtomic(
        run.ports,
        join(run.reportRoot, 'harness.json'),
        `${portable.scrubJSON(JSON.stringify(run.harness, null, 2))}\n`,
      ),
    );
  });
