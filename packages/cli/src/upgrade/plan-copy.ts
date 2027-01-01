import { join } from 'node:path';
import { causeOf, NamedError, op, panic, settle } from '@better-effect/core';
import type { Op, RunContext } from '@better-effect/core';
import { isArray, isString } from '@better-effect/kernel/guards';
import { isNotDirectory } from '../node-support.ts';
import type { Fs, Ports } from '../ports.ts';
import { SKIPPED_DIRECTORIES } from '../project.ts';
import { REPORT_DIR } from '../report-model.ts';
import type { MigrationReport } from '../report-model.ts';
import { DEFAULT_STAGES } from '../upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../upgrade.ts';
import { sha256 } from './files.ts';
import { checkSignal } from './run.ts';
import { PLAN_FOLDER_PREFIX } from './workspace.ts';

export interface CapturedReport {
  report?: MigrationReport;
}

class PlanScanError extends NamedError('PlanScanError')<{
  readonly message: string;
  readonly path: string;
}> {}

interface PlanInputsSnapshot {
  readonly acquisitionContext: RunContext;
  readonly savedContext: RunContext;
  readonly savedPorts: Ports;
  readonly saved: UpgradeOptions;
}

function contextOf(signal: AbortSignal | undefined, clock: RunContext['clock']): RunContext {
  return {
    ...(signal === undefined ? {} : { signal }),
    ...(clock === undefined ? {} : { clock }),
  };
}

export function snapshotPlanInputs(
  options: UpgradeOptions,
  ports: Ports,
  signal: AbortSignal | undefined,
  context: RunContext | undefined,
): PlanInputsSnapshot {
  const clock = context?.clock;
  const optionsSnapshot = { ...options };
  const stages = { ...optionsSnapshot.stages };
  return {
    acquisitionContext: contextOf(undefined, clock),
    savedContext: contextOf(signal, clock),
    savedPorts: { exec: ports.exec, fs: ports.fs, git: ports.git, env: ports.env },
    saved: { ...optionsSnapshot, stages },
  };
}

function enqueueChildren(pending: string[], parent: string, names: readonly string[]): void {
  for (const name of names) {
    const kept =
      name !== '.git' && !name.startsWith(PLAN_FOLDER_PREFIX) && !SKIPPED_DIRECTORIES.has(name);
    if (kept) pending.push(parent === '' ? name : `${parent}/${name}`);
  }
}

function unreadable(path: string): never {
  return panic(new PlanScanError({ message: `plan: cannot read the copy: ${path}`, path }));
}

function listedNames(listed: unknown, path: string): readonly string[] {
  if (!isArray(listed)) return unreadable(path);
  return Array.from(listed, (name) => (isString(name) ? name : unreadable(path)));
}

function readContent(content: unknown, path: string): string {
  return isString(content) ? content : unreadable(path);
}

const visitEntry = (
  root: string,
  relative: string,
  fs: Fs,
  pending: string[],
  hashed: Map<string, string>,
  signal: AbortSignal | undefined,
): Op<void> =>
  op('visitPlanEntry')(async (ctx): Promise<void> => {
    checkSignal(signal);
    const absolute = relative === '' ? root : join(root, relative);
    const listed = await ctx.use(settle(op('listPlanEntry')(async () => fs.list(absolute))));
    checkSignal(signal);
    if (listed.kind === 'ok') {
      enqueueChildren(pending, relative, listedNames(listed.value, absolute));
      return;
    }
    const cause = causeOf(listed);
    if (!isNotDirectory(cause) || relative === '') panic(cause);
    hashed.set(relative, sha256(readContent(await fs.readText(absolute), absolute)));
    checkSignal(signal);
  });

export const scanTree = (
  root: string,
  fs: Fs,
  signal: AbortSignal | undefined,
): Op<ReadonlyMap<string, string>> =>
  op('scanPlanTree')(async (ctx): Promise<ReadonlyMap<string, string>> => {
    const pending = [''];
    const hashed = new Map<string, string>();
    while (pending.length > 0) {
      const relative = pending.pop();
      if (relative === undefined) break;
      await ctx.use(visitEntry(root, relative, fs, pending, hashed, signal));
    }
    return hashed;
  });

const emptyRepair: UpgradeStages['repair'] = async () =>
  Promise.resolve({
    rounds: 0,
    changedFiles: [],
    remaining: [],
    unknownFailureSites: [],
    exitCode: 0,
  });

const emptyCheck: UpgradeStages['check'] = async () =>
  Promise.resolve({
    findings: [],
    warnings: [],
    clean: true,
    progress: { files: 0, filesWithEffect: 0 },
    exitCode: 0,
  });

export function capturingWrite(
  stages: Partial<UpgradeStages>,
  captured: CapturedReport,
): UpgradeStages['writeReport'] {
  const { writeReport: delegate = DEFAULT_STAGES.writeReport } = stages;
  return async (dir, report, ports, scrub) => {
    captured.report = report;
    return delegate(dir, report, ports, scrub);
  };
}

export function copyOptions(
  options: UpgradeOptions,
  stages: Partial<UpgradeStages>,
  root: string,
  format: 'text' | 'json',
  writeReport: UpgradeStages['writeReport'],
): UpgradeOptions {
  return {
    ...options,
    cwd: root,
    plan: format,
    install: false,
    bench: false,
    reportDir: REPORT_DIR,
    stages: { ...stages, repair: emptyRepair, check: emptyCheck, writeReport },
  };
}
