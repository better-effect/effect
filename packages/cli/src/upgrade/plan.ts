import { join } from 'node:path';
import { causeOf, NamedError, op, panic, settle } from '@better-effect/core';
import type { Op, RunContext } from '@better-effect/core';
import {
  errorMessage,
  isArray,
  isBoolean,
  isNonNegativeSafeInteger,
  isRecord,
  isString,
} from '@better-effect/kernel/guards';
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
    readonly byOutcome: MigrationReport['summary']['byOutcome'];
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

function snapshotPlanInputs(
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

function itemsOf<Item>(
  source: unknown,
  project: (entry: unknown) => Item | undefined,
): readonly Item[] | undefined {
  if (!isArray(source)) return undefined;
  const items: Item[] = [];
  for (const entry of source) {
    const item = project(entry);
    if (item === undefined) return undefined;
    items.push(item);
  }
  return items;
}

const textValue = (value: unknown): string | undefined => (isString(value) ? value : undefined);

function siteCounts(source: unknown): ReadonlyMap<string, number> | undefined {
  const rows = itemsOf(source, (entry): readonly [string, number] | undefined => {
    if (!isRecord(entry)) return undefined;
    const { file, sites } = entry;
    return isString(file) && isArray(sites) ? [file, sites.length] : undefined;
  });
  return rows === undefined ? undefined : new Map(rows);
}

function addedPackages(source: unknown): PlanOutput['packages']['added'] | undefined {
  return itemsOf(source, (entry) => {
    if (!isRecord(entry)) return undefined;
    const { name, version, dev } = entry;
    return isString(name) && isString(version) && isBoolean(dev)
      ? { name, version, dev }
      : undefined;
  })?.toSorted(byName);
}

function removedPackages(source: unknown): PlanOutput['packages']['removed'] | undefined {
  return itemsOf(source, (entry) => {
    if (!isRecord(entry)) return undefined;
    const { name, version } = entry;
    return isString(name) && isString(version) ? { name, version } : undefined;
  })?.toSorted(byName);
}

function packagesOf(source: unknown): PlanOutput['packages'] | undefined {
  if (!isRecord(source)) return undefined;
  const { added, removed } = source;
  const addedRows = addedPackages(added);
  const removedRows = removedPackages(removed);
  return addedRows === undefined || removedRows === undefined
    ? undefined
    : { added: addedRows, removed: removedRows };
}

function generatedOf(source: unknown): PlanOutput['generated'] | undefined {
  if (!isRecord(source)) return undefined;
  const { airlocks, helpers, policies } = source;
  const airlockPaths = itemsOf(airlocks, textValue)?.toSorted(compare);
  const helperPaths = itemsOf(helpers, textValue)?.toSorted(compare);
  if (airlockPaths === undefined || helperPaths === undefined) return undefined;
  const paths = { airlocks: airlockPaths, helpers: helperPaths };
  if (policies === undefined) return paths;
  return isString(policies) ? { ...paths, policies } : undefined;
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

function hasCounts<Field extends string>(
  counts: Readonly<Record<string, number>>,
  fields: readonly Field[],
): counts is Readonly<Record<string, number>> & Readonly<Record<Field, number>> {
  return fields.every((field) => Object.hasOwn(counts, field));
}

function countsOf<Field extends string>(
  source: unknown,
  fields: readonly Field[],
): Readonly<Record<Field, number>> | undefined {
  const counts = plainCounts(source, (record) =>
    fields.map((field): readonly [string, unknown] => [field, record[field]]),
  );
  return counts !== undefined && hasCounts(counts, fields) ? counts : undefined;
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
  const packages = packagesOf(report.dependencies);
  const generated = generatedOf(report.generated);
  if (packages === undefined || generated === undefined) return missingReport();
  return { files, sites: { total, byOutcome }, groups, packages, generated, notes };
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
  const { writeReport: delegate = DEFAULT_STAGES.writeReport } = stages;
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
    const sites = siteCounts(report.files);
    if (sites === undefined) return missingReport();
    const files = changedRows(before, after, sites);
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
    const signalled = await ctx.use(
      settle(
        op('readPlanSignal')(async () => {
          const signal = context?.signal;
          await Promise.resolve();
          return signal;
        }),
      ),
    );
    if (signalled.kind !== 'ok') return copyFailure(undefined, causeOf(signalled));
    const signal = signalled.value;
    checkSignal(signal);
    const snapshot = await ctx.use(
      settle(
        op('snapshotPlanInputs')(async () => {
          const inputs = snapshotPlanInputs(options, ports, signal, context);
          await Promise.resolve();
          return inputs;
        }),
      ),
    );
    if (snapshot.kind !== 'ok') return copyFailure(signal, causeOf(snapshot));
    const { acquisitionContext, savedContext, savedPorts, saved } = snapshot.value;
    checkSignal(signal);
    const settled = await ctx.use(
      settle(
        op('settlePlanWorkspace')(async (inner): Promise<PlanResult> => {
          checkSignal(signal);
          const workspace = await acquirePlanWorkspace(saved.cwd, savedPorts, acquisitionContext);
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
