import { join } from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op, RunContext } from '@better-effect/core';
import { errorMessage, isNonNegativeSafeInteger, isRecord } from '@better-effect/kernel/guards';
import { hasBundlerConfig } from '../bench/bundle.ts';
import { ExitCode } from '../exit-codes.ts';
import { isNotDirectory } from '../node-support.ts';
import type { Fs, Ports } from '../ports.ts';
import { SKIPPED_DIRECTORIES } from '../project.ts';
import { compare, OUTCOMES, REPORT_DIR } from '../report-model.ts';
import type { MigrationReport } from '../report-model.ts';
import { DEFAULT_STAGES, upgradeOutcome } from '../upgrade.ts';
import type { UpgradeOptions, UpgradeOutcome, UpgradeStages } from '../upgrade.ts';
import { sha256 } from './files.ts';
import { checkSignal } from './run.ts';
import { PLAN_FOLDER_PREFIX, acquirePlanWorkspace } from './workspace.ts';
import type { PlanWorkspace } from './workspace.ts';

export interface PlanFile {
  readonly file: string;
  readonly change: 'changed' | 'added' | 'removed';
  readonly sites: number;
}

export interface PlanOutput {
  readonly files: readonly PlanFile[];
  readonly sites: {
    readonly total: number;
    readonly byOutcome: Readonly<Record<string, number>>;
  };
  readonly groups: Readonly<Record<string, number>>;
  readonly packages: {
    readonly added: readonly {
      readonly name: string;
      readonly version: string;
      readonly dev: boolean;
    }[];
    readonly removed: readonly { readonly name: string; readonly version: string }[];
  };
  readonly generated: MigrationReport['generated'];
  readonly notes: readonly string[];
}

export interface PlanResult {
  readonly exitCode: ExitCode;
  readonly text: string;
}

const PLAN_FAILED_PREFIX = 'plan: the run on the copy failed: ';
const PLAN_REASON_JOINER = ' / ';
const PLAN_INSTALL_NOTE = 'plan: install and the benchmark are skipped';
const PLAN_OMITTED_NOTE = 'plan: repair, check, format, polish and harness are omitted';
const PLAN_CONFIG_NOTE =
  'plan: the rslib config was not run, so entry files named only there are not composed';
const PLAN_IGNORE_NOTE =
  'plan: upgrade leaves .gitignore unchanged if a pattern already ignores be-check.jsonl';
const LINE_BREAK = Object.freeze(/[ \t]*(?:\r\n|[\r\n\u2028\u2029])[ \t]*/u);
const FIRST_BREAK = Object.freeze(/\r\n|[\n\r\u2028\u2029]/u);

interface CapturedReport {
  report?: MigrationReport;
}

interface PlanInputsSnapshot {
  readonly signal: AbortSignal | undefined;
  readonly savedContext: RunContext | undefined;
  readonly saved: UpgradeOptions;
}

interface ContextFields {
  readonly signal: RunContext['signal'];
  readonly clock: RunContext['clock'];
  readonly random: RunContext['random'];
  readonly attempt: RunContext['attempt'];
  readonly waitUntil: RunContext['waitUntil'];
  readonly shutdown: RunContext['shutdown'];
  readonly detachGraceMs: RunContext['detachGraceMs'];
  readonly runHook: RunContext['runHook'];
}

function savedContextOf(fields: ContextFields): RunContext {
  let saved: RunContext = {};
  if (fields.signal !== undefined) saved = { ...saved, signal: fields.signal };
  if (fields.clock !== undefined) saved = { ...saved, clock: fields.clock };
  if (fields.random !== undefined) saved = { ...saved, random: fields.random };
  if (fields.attempt !== undefined) saved = { ...saved, attempt: fields.attempt };
  if (fields.waitUntil !== undefined) saved = { ...saved, waitUntil: fields.waitUntil };
  if (fields.shutdown !== undefined) saved = { ...saved, shutdown: fields.shutdown };
  if (fields.detachGraceMs !== undefined) saved = { ...saved, detachGraceMs: fields.detachGraceMs };
  if (fields.runHook !== undefined) saved = { ...saved, runHook: fields.runHook };
  return saved;
}

function clockContextOf(context: RunContext | undefined): RunContext | undefined {
  const clock = context?.clock;
  return clock === undefined ? undefined : { clock };
}

function snapshotPlanInputs(options: UpgradeOptions, context?: RunContext): PlanInputsSnapshot {
  const fields: ContextFields = {
    signal: context?.signal,
    clock: context?.clock,
    random: context?.random,
    attempt: context?.attempt,
    waitUntil: context?.waitUntil,
    shutdown: context?.shutdown,
    detachGraceMs: context?.detachGraceMs,
    runHook: context?.runHook,
  };
  const optionsSnapshot = { ...options };
  const stages = { ...optionsSnapshot.stages };
  return {
    signal: fields.signal,
    savedContext: context === undefined ? undefined : savedContextOf(fields),
    saved: { ...optionsSnapshot, stages },
  };
}

const byName = (left: { readonly name: string }, right: { readonly name: string }): number =>
  compare(left.name, right.name);

function joinedReason(failure: string): string {
  return failure.trim().split(LINE_BREAK).join(PLAN_REASON_JOINER);
}

export function planFailureLine(exitCode: ExitCode, failure: string | undefined): string {
  const joined = failure === undefined ? '' : joinedReason(failure);
  const reason = joined === '' ? `exit code ${String(exitCode)}` : joined;
  return `${PLAN_FAILED_PREFIX}${reason}`;
}

function copyFailure(signal: AbortSignal | undefined, cause: unknown): PlanResult {
  if (signal?.aborted === true) panic(signal.reason);
  const [line] = errorMessage(cause).split(FIRST_BREAK);
  return { exitCode: ExitCode.INTERNAL, text: `${line ?? ''}\n` };
}

function outcomeResult(outcome: UpgradeOutcome): PlanResult | undefined {
  if (outcome.exitCode === ExitCode.OK) return undefined;
  return {
    exitCode: outcome.exitCode,
    text: `${planFailureLine(outcome.exitCode, outcome.failure)}\n`,
  };
}

function enqueueChildren(pending: string[], parent: string, names: readonly string[]): void {
  for (const name of names) {
    const kept =
      name !== '.git' && !name.startsWith(PLAN_FOLDER_PREFIX) && !SKIPPED_DIRECTORIES.has(name);
    if (kept) pending.push(parent === '' ? name : `${parent}/${name}`);
  }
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
      enqueueChildren(pending, relative, listed.value);
      return;
    }
    const cause = causeOf(listed);
    if (!isNotDirectory(cause) || relative === '') panic(cause);
    hashed.set(relative, sha256(await fs.readText(absolute)));
    checkSignal(signal);
  });

const scanTree = (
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

function fileRow(
  file: string,
  previous: string | undefined,
  next: string | undefined,
  sites: number,
): readonly PlanFile[] {
  if (previous === next) return [];
  if (previous === undefined) return [{ file, change: 'added', sites }];
  if (next === undefined) return [{ file, change: 'removed', sites }];
  return [{ file, change: 'changed', sites }];
}

function changedRows(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  sites: ReadonlyMap<string, number>,
): readonly PlanFile[] {
  const names = [...new Set([...before.keys(), ...after.keys()])].toSorted(compare);
  return names.flatMap((file) =>
    fileRow(file, before.get(file), after.get(file), sites.get(file) ?? 0),
  );
}

function siteCounts(report: MigrationReport): ReadonlyMap<string, number> {
  return new Map(report.files.map((file) => [file.file, file.sites.length]));
}

function addedPackages(
  added: MigrationReport['dependencies']['added'],
): PlanOutput['packages']['added'] {
  return added
    .map((row) => ({ name: row.name, version: row.version, dev: row.dev }))
    .toSorted(byName);
}

function removedPackages(
  removed: MigrationReport['dependencies']['removed'],
): PlanOutput['packages']['removed'] {
  return removed.map((row) => ({ name: row.name, version: row.version })).toSorted(byName);
}

function generatedOf(generated: MigrationReport['generated']): PlanOutput['generated'] {
  const policies = generated.policies;
  const paths = {
    airlocks: [...generated.airlocks].toSorted(compare),
    helpers: [...generated.helpers].toSorted(compare),
  };
  return policies === undefined ? paths : { ...paths, policies };
}

function plainCounts(
  source: unknown,
  entries: (record: Readonly<Record<string, unknown>>) => Iterable<readonly [string, unknown]>,
): Readonly<Record<string, number>> | undefined {
  if (!isRecord(source)) return undefined;
  const counts: Record<string, number> = {};
  for (const [field, raw] of entries(source)) {
    if (!isNonNegativeSafeInteger(raw)) return undefined;
    counts[field] = raw;
  }
  return counts;
}

function countsOf(
  source: unknown,
  fields: readonly string[],
): Readonly<Record<string, number>> | undefined {
  return plainCounts(source, (record) =>
    fields.map((field): readonly [string, unknown] => [field, record[field]]),
  );
}

function groupCountsOf(source: unknown): Readonly<Record<string, number>> | undefined {
  return plainCounts(source, (record) => Object.entries(record));
}

function outputOf(
  files: readonly PlanFile[],
  report: MigrationReport,
  notes: readonly string[],
): PlanOutput | PlanResult {
  const summary = report.summary;
  const rawTotal = summary.sites;
  const total = isNonNegativeSafeInteger(rawTotal) ? rawTotal : undefined;
  const byOutcome = countsOf(summary.byOutcome, OUTCOMES);
  const groups = groupCountsOf(summary.byGroup);
  if (total === undefined || byOutcome === undefined || groups === undefined)
    return missingReport();
  const generated = generatedOf(report.generated);
  return {
    files,
    sites: { total, byOutcome },
    groups,
    packages: {
      added: addedPackages(report.dependencies.added),
      removed: removedPackages(report.dependencies.removed),
    },
    generated,
    notes,
  };
}

function isPlanOutput(value: PlanOutput | PlanResult): value is PlanOutput {
  return !('exitCode' in value);
}

function changesGitignore(files: readonly PlanFile[]): boolean {
  return files.some((row) => row.file === '.gitignore');
}

function planNotes(
  workspaceNotes: readonly string[],
  files: readonly PlanFile[],
  hasConfig: boolean,
): readonly string[] {
  return [
    ...workspaceNotes,
    PLAN_INSTALL_NOTE,
    PLAN_OMITTED_NOTE,
    ...(hasConfig ? [PLAN_CONFIG_NOTE] : []),
    ...(changesGitignore(files) ? [PLAN_IGNORE_NOTE] : []),
  ];
}

function fileLines(files: readonly PlanFile[]): readonly string[] {
  return files.map((row) => `${row.change} ${row.file} (${String(row.sites)} sites)`);
}
function outcomeLines(sites: PlanOutput['sites']): readonly string[] {
  return OUTCOMES.map((name) => `${name} ${String(sites.byOutcome[name])}`);
}
function groupLines(groups: PlanOutput['groups']): readonly string[] {
  return Object.entries(groups).map(([name, count]) => `${name} ${String(count)}`);
}
function packageLines(packages: PlanOutput['packages']): readonly string[] {
  return [
    ...packages.added.map((row) => `added ${row.name} ${row.version}`),
    ...packages.removed.map((row) => `removed ${row.name} ${row.version}`),
  ];
}
function generatedLines(generated: PlanOutput['generated']): readonly string[] {
  return [
    ...generated.airlocks,
    ...generated.helpers,
    ...(generated.policies === undefined ? [] : [generated.policies]),
  ];
}

function textOf(output: PlanOutput): string {
  return [
    'files:',
    ...fileLines(output.files),
    `sites: total ${String(output.sites.total)}`,
    ...outcomeLines(output.sites),
    'groups:',
    ...groupLines(output.groups),
    'packages:',
    ...packageLines(output.packages),
    'generated:',
    ...generatedLines(output.generated),
    'notes:',
    ...output.notes,
  ].join('\n');
}

function renderPlan(format: 'text' | 'json', output: PlanOutput): string {
  const body = format === 'json' ? JSON.stringify(output) : textOf(output);
  return `${body}\n`;
}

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

function capturingWrite(
  stages: Partial<UpgradeStages>,
  captured: CapturedReport,
): UpgradeStages['writeReport'] {
  const delegate = stages.writeReport ?? DEFAULT_STAGES.writeReport;
  return async (dir, report, ports, scrub) => {
    captured.report = report;
    return delegate(dir, report, ports, scrub);
  };
}

function copyOptions(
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

const readTree = (
  root: string,
  fs: Fs,
  signal: AbortSignal | undefined,
): Op<ReadonlyMap<string, string> | PlanResult> =>
  op('readPlanTree')(async (ctx): Promise<ReadonlyMap<string, string> | PlanResult> => {
    const read = await ctx.use(settle(scanTree(root, fs, signal)));
    return read.kind === 'ok' ? read.value : copyFailure(signal, causeOf(read));
  });

function isTree(
  value: ReadonlyMap<string, string> | PlanResult,
): value is ReadonlyMap<string, string> {
  return value instanceof Map;
}

const previewOf = (
  workspace: PlanWorkspace,
  before: ReadonlyMap<string, string>,
  report: MigrationReport,
  format: 'text' | 'json',
  signal: AbortSignal | undefined,
): Op<PlanResult> =>
  op('previewOf')(async (ctx): Promise<PlanResult> => {
    const after = await ctx.use(readTree(workspace.root, workspace.ports.fs, signal));
    if (!isTree(after)) return after;
    const hasConfig = await ctx.use(hasBundlerConfig(workspace.root, workspace.ports));
    checkSignal(signal);
    const files = changedRows(before, after, siteCounts(report));
    const notes = planNotes(workspace.notes, files, hasConfig);
    const output = outputOf(files, report, notes);
    if (!isPlanOutput(output)) return output;
    return { exitCode: ExitCode.OK, text: renderPlan(format, output) };
  });

function missingReport(): PlanResult {
  const text = `${planFailureLine(ExitCode.INTERNAL, undefined)}\n`;
  return { exitCode: ExitCode.INTERNAL, text };
}

const planInWorkspace = (
  workspace: PlanWorkspace,
  options: UpgradeOptions,
  format: 'text' | 'json',
  context: RunContext | undefined,
): Op<PlanResult> =>
  op('planInWorkspace')(async (ctx): Promise<PlanResult> => {
    const signal = context?.signal;
    await Promise.resolve();
    checkSignal(signal);
    const before = await ctx.use(readTree(workspace.root, workspace.ports.fs, signal));
    if (!isTree(before)) return before;
    const captured: CapturedReport = {};
    const stages = options.stages ?? {};
    const finished = await ctx.use(
      settle(
        upgradeOutcome(
          copyOptions(options, stages, workspace.root, format, capturingWrite(stages, captured)),
          workspace.ports,
          context,
        ),
      ),
    );
    if (finished.kind !== 'ok') return copyFailure(signal, causeOf(finished));
    checkSignal(signal);
    const failed = outcomeResult(finished.value);
    if (failed !== undefined) return failed;
    const { report } = captured;
    if (report === undefined) return missingReport();
    return ctx.use(previewOf(workspace, before, report, format, signal));
  });

export const runPlan = (
  options: UpgradeOptions,
  ports: Ports,
  format: 'text' | 'json',
  context?: RunContext,
): Op<PlanResult> =>
  op('runPlan')(async (ctx): Promise<PlanResult> => {
    const snapshot = await ctx.use(
      settle(
        op('snapshotPlanInputs')(async () => {
          const inputs = snapshotPlanInputs(options, context);
          await Promise.resolve();
          return inputs;
        }),
      ),
    );
    if (snapshot.kind !== 'ok') return copyFailure(undefined, causeOf(snapshot));
    const { signal, savedContext, saved } = snapshot.value;
    checkSignal(signal);
    const settled = await ctx.use(
      settle(
        op('settlePlanWorkspace')(async (inner): Promise<PlanResult> => {
          checkSignal(signal);
          const workspace = await acquirePlanWorkspace(
            saved.cwd,
            ports,
            clockContextOf(savedContext),
          );
          await using ownedWorkspace = workspace;
          checkSignal(signal);
          return await inner.use(planInWorkspace(ownedWorkspace, saved, format, savedContext));
        }),
      ),
    );
    checkSignal(signal);
    if (settled.kind !== 'ok') return copyFailure(signal, causeOf(settled));
    return settled.value;
  });
