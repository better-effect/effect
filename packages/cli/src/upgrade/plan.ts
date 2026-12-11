import { join } from 'node:path';
import { causeOf, panic } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { errorMessage } from '@better-effect/kernel/guards';
import { isMissingPath, isNotDirectory } from '../airlocks/node.ts';
import { hasBundlerConfig } from '../bench/bundle.ts';
import { ExitCode } from '../exit-codes.ts';
import type { Fs, Ports } from '../ports.ts';
import { REPORT_DIR, writeReport } from '../report.ts';
import type { MigrationReport, SiteOutcome } from '../report.ts';
import { upgradeOutcome } from '../upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../upgrade.ts';
import { sha256 } from './files.ts';
import { acquirePlanWorkspace, isLeftOut } from './workspace.ts';
import type { PlanWorkspace } from './workspace.ts';

export const PLAN_FAILED_PREFIX = 'plan: the run on the copy failed: ';

export const PLAN_REASON_JOINER = ' / ';

export const PLAN_INSTALL_NOTE =
  'plan: no package was installed, so the packages are the planned changes';

export const PLAN_OMITTED_NOTE =
  'plan: repair, check, format, polish and harness did not run, so a real upgrade can change more';

export const PLAN_CONFIG_NOTE =
  'plan: the rslib config was not run, so entry files named only there are not composed';

const LINE_BREAKS = Object.freeze(/[\n\r\u2028\u2029]+/u);

export interface PlanFile {
  readonly file: string;
  readonly change: 'changed' | 'added' | 'removed';
  readonly sites: number;
}

export interface PlanOutput {
  readonly files: readonly PlanFile[];
  readonly sites: {
    readonly total: number;
    readonly byOutcome: Readonly<Record<SiteOutcome, number>>;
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
  readonly generated: {
    readonly airlocks: readonly string[];
    readonly helpers: readonly string[];
  };
  readonly notes: readonly string[];
}

export interface PlanResult {
  readonly exitCode: ExitCode;
  readonly text: string;
}

type Hashes = ReadonlyMap<string, string>;

function oneLine(text: string): string {
  return text
    .split(LINE_BREAKS)
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(PLAN_REASON_JOINER);
}

export function planFailureLine(exitCode: ExitCode, failure: string | undefined): string {
  const reason = oneLine(failure ?? '');
  return `${PLAN_FAILED_PREFIX}${reason === '' ? `exit code ${String(exitCode)}` : reason}`;
}

function failed(exitCode: ExitCode, failure: string | undefined): PlanResult {
  return { exitCode, text: `${planFailureLine(exitCode, failure)}\n` };
}

async function hashInto(
  found: Map<string, string>,
  fs: Fs,
  root: string,
  file: string,
): Promise<void> {
  const path = join(root, file);
  const listed = await attempt(async () => fs.list(path));
  if (listed.kind === 'ok') {
    for (const name of listed.value.filter((entry) => !isLeftOut(entry))) {
      await hashInto(found, fs, root, file === '' ? name : `${file}/${name}`);
    }
    return;
  }
  const reason = causeOf(listed);
  if (isNotDirectory(reason)) {
    found.set(file, sha256(await fs.readText(path)));
    return;
  }
  if (!isMissingPath(reason)) panic(reason);
}

async function hashesOf({ root, ports }: PlanWorkspace): Promise<Hashes> {
  const found = new Map<string, string>();
  await hashInto(found, ports.fs, root, '');
  return found;
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function compareName(left: { readonly name: string }, right: { readonly name: string }): number {
  return compareText(left.name, right.name);
}

function changeOf(before: Hashes, after: Hashes, file: string): PlanFile['change'] {
  if (!before.has(file)) return 'added';
  return after.has(file) ? 'changed' : 'removed';
}

function planFiles(before: Hashes, after: Hashes, report: MigrationReport): readonly PlanFile[] {
  const sites = new Map(report.files.map((entry) => [entry.file, entry.sites.length]));
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((file) => before.get(file) !== after.get(file))
    .toSorted(compareText)
    .map((file) => ({ file, change: changeOf(before, after, file), sites: sites.get(file) ?? 0 }));
}

function planOutput(
  report: MigrationReport,
  files: readonly PlanFile[],
  notes: readonly string[],
): PlanOutput {
  const { summary, dependencies, generated } = report;
  const groups = Object.entries(summary.byGroup).toSorted(([a], [b]) => compareText(a, b));
  return {
    files,
    sites: { total: summary.sites, byOutcome: summary.byOutcome },
    groups: Object.fromEntries(groups),
    packages: {
      added: dependencies.added
        .map(({ name, version, dev }) => ({ name, version, dev }))
        .toSorted(compareName),
      removed: dependencies.removed
        .map(({ name, version }) => ({ name, version }))
        .toSorted(compareName),
    },
    generated: {
      airlocks: generated.airlocks.toSorted(compareText),
      helpers: generated.helpers.toSorted(compareText),
    },
    notes,
  };
}

function section(title: string, lines: readonly string[]): readonly string[] {
  if (lines.length === 0) return [`${title}: none`];
  return [`${title}:`, ...lines.map((line) => `  ${line}`)];
}

function countLines(counts: Readonly<Record<string, number>>): readonly string[] {
  return Object.entries(counts).map(([name, count]) => `${name} ${String(count)}`);
}

function textOf({ files, sites, groups, packages, generated, notes }: PlanOutput): string {
  return [
    ...section(
      'files',
      files.map(({ file, change, sites: count }) => `${change} ${file}, sites ${String(count)}`),
    ),
    `sites: ${String(sites.total)} (${countLines(sites.byOutcome).join(', ')})`,
    ...section('groups', countLines(groups)),
    ...section('packages', [
      ...packages.added.map(
        ({ name, version, dev }) => `add ${name} ${version}${dev ? ' (dev)' : ''}`,
      ),
      ...packages.removed.map(({ name, version }) => `remove ${name} ${version}`),
    ]),
    ...section('generated', [...generated.airlocks, ...generated.helpers]),
    ...section('notes', notes),
    '',
  ].join('\n');
}

async function skippedRepair(): ReturnType<UpgradeStages['repair']> {
  return Promise.resolve({
    rounds: 0,
    changedFiles: [],
    remaining: [],
    unknownFailureSites: [],
    exitCode: ExitCode.OK,
  });
}

async function skippedCheck(): ReturnType<UpgradeStages['check']> {
  return Promise.resolve({
    findings: [],
    warnings: [],
    clean: true,
    progress: { files: 0, filesWithEffect: 0 },
    exitCode: ExitCode.OK,
  });
}

function copyOptions(
  options: UpgradeOptions,
  format: 'text' | 'json',
  root: string,
  reports: MigrationReport[],
): UpgradeOptions {
  const write = options.stages?.writeReport ?? writeReport;
  return {
    ...options,
    cwd: root,
    plan: format,
    install: false,
    bench: false,
    reportDir: REPORT_DIR,
    stages: {
      ...options.stages,
      repair: skippedRepair,
      check: skippedCheck,
      writeReport: async (dir, report, ports) => {
        reports.push(report);
        return write(dir, report, ports);
      },
    },
  };
}

async function notesOf({ root, ports, notes }: PlanWorkspace): Promise<readonly string[]> {
  const configured = await hasBundlerConfig({ path: root, gitSha: '' }, ports);
  return [
    ...notes,
    PLAN_INSTALL_NOTE,
    PLAN_OMITTED_NOTE,
    ...(configured ? [PLAN_CONFIG_NOTE] : []),
  ];
}

async function planInCopy(
  options: UpgradeOptions,
  ports: Ports,
  format: 'text' | 'json',
): Promise<PlanResult> {
  await using workspace = await acquirePlanWorkspace(options.cwd, ports);
  const before = await hashesOf(workspace);
  const reports: MigrationReport[] = [];
  const outcome = await upgradeOutcome(
    copyOptions(options, format, workspace.root, reports),
    workspace.ports,
  );
  if (outcome.exitCode !== ExitCode.OK) return failed(outcome.exitCode, outcome.failure);
  const [report] = reports;
  if (report === undefined) return failed(ExitCode.INTERNAL, 'no report was built');
  const files = planFiles(before, await hashesOf(workspace), report);
  const plan = planOutput(report, files, await notesOf(workspace));
  const text = format === 'json' ? `${JSON.stringify(plan, null, 2)}\n` : textOf(plan);
  return { exitCode: ExitCode.OK, text };
}

export async function runPlan(
  options: UpgradeOptions,
  ports: Ports,
  format: 'text' | 'json',
): Promise<PlanResult> {
  const planned = await attempt(async () => planInCopy(options, ports, format));
  if (planned.kind === 'ok') return planned.value;
  return { exitCode: ExitCode.INTERNAL, text: `${oneLine(errorMessage(causeOf(planned)))}\n` };
}
