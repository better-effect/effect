import { op, unreachable } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import { writeAtomic } from './atomic-write.ts';
import { benchmarkLines } from './report-benchmark.ts';
import { projectBenchLines } from './report-project-benches.ts';
import type { Ports } from './ports.ts';
import {
  CONFIDENCES,
  OUTCOMES,
  REPORT_DIR,
  TARGETS,
  UNKNOWN_GROUP,
  compare,
} from './report-model.ts';
import type {
  Confidence,
  FileRecord,
  MappingRow,
  MigrationReport,
  ReportParts,
  SiteInput,
  SiteRecord,
} from './report-model.ts';
import type { ToolingChange } from './types.ts';

export { REPORT_DIR, UNKNOWN_GROUP } from './report-model.ts';
export type {
  Confidence,
  DependencyRecord,
  FileRecord,
  MappingRow,
  MigrationReport,
  ReportParts,
  SiteInput,
  SiteOutcome,
  SiteRecord,
  TargetKind,
} from './report-model.ts';

function countBy<K extends string>(keys: readonly K[], values: readonly K[]): Record<K, number> {
  const counts: Partial<Record<K, number>> = {};
  for (const key of keys) counts[key] = 0;
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  const isComplete = (candidate: Partial<Record<K, number>>): candidate is Record<K, number> =>
    keys.every((key) => candidate[key] !== undefined);
  return isComplete(counts) ? counts : unreachable('countBy lost a key');
}

const firstDifference = (...orders: readonly number[]): number =>
  orders.find((order) => order !== 0) ?? 0;

function tally(values: readonly string[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts].toSorted(([a], [b]) => compare(a, b)));
}

const siteId = (site: SiteInput): string =>
  `${site.file}:${String(site.line)}:${String(site.column)}`;

const missingRow = (site: SiteInput): MappingRow => ({
  row: { id: site.key, ref: '' },
  group: UNKNOWN_GROUP,
  outcome: 'defaulted',
  confidence: 'low',
  semantics: [],
  decisions: [],
});

function recordOf(site: SiteInput, row: MappingRow | undefined): SiteRecord {
  const mapped = row ?? missingRow(site);
  return {
    id: siteId(site),
    line: site.line,
    column: site.column,
    from: site.from,
    to: site.to,
    row: mapped.row,
    group: mapped.group,
    outcome: site.fallback === undefined ? mapped.outcome : 'fallback',
    confidence: mapped.confidence,
    semantics: mapped.semantics,
    decisions: mapped.decisions,
    ...(site.fallback === undefined ? {} : { fallback: site.fallback }),
  };
}

function siteProblems(site: SiteInput, row: MappingRow | undefined, known: ReadonlySet<string>) {
  const id = siteId(site);
  const problems: string[] = [];
  if (row === undefined) problems.push(`site ${id}: no mapping entry for \`${site.key}\``);
  if (!known.has(site.file)) problems.push(`site ${id}: file is not in the scanned files`);
  return problems;
}

function fileRecords(
  scanned: ReportParts['files'],
  byFile: ReadonlyMap<string, SiteRecord[]>,
): FileRecord[] {
  const known = new Set(scanned.map((entry) => entry.file));
  const listed = scanned.map((entry) => entry.file);
  const unlisted = [...byFile.keys()].filter((file) => !known.has(file));
  const hashes = new Map(scanned.map((entry) => [entry.file, entry] as const));
  return [...listed, ...unlisted].toSorted(compare).map((file) => ({
    file,
    changed: (hashes.get(file)?.sha256Before ?? '') !== (hashes.get(file)?.sha256After ?? ''),
    sha256Before: hashes.get(file)?.sha256Before ?? '',
    sha256After: hashes.get(file)?.sha256After ?? '',
    sites: byFile.get(file) ?? [],
  }));
}

function summaryOf(
  files: readonly FileRecord[],
  sites: readonly SiteRecord[],
  repairRounds: number,
): MigrationReport['summary'] {
  return {
    files: files.length,
    filesChanged: files.filter((file) => file.changed).length,
    sites: sites.length,
    byOutcome: countBy(
      OUTCOMES,
      sites.map((site) => site.outcome),
    ),
    byConfidence: countBy(
      CONFIDENCES,
      sites.map((site) => site.confidence),
    ),
    byTarget: countBy(
      TARGETS,
      sites.map((site) => site.to.kind),
    ),
    byGroup: tally(sites.map((site) => site.group)),
    semantics: tally(sites.flatMap((site) => site.semantics)),
    repairRounds,
  };
}

function optionalSections(parts: ReportParts): Partial<MigrationReport> {
  return {
    ...(parts.harness === undefined ? {} : { harness: parts.harness }),
    ...(parts.spansNote === undefined ? {} : { spansNote: parts.spansNote }),
    ...(parts.repairNote === undefined ? {} : { repairNote: parts.repairNote }),
    ...(parts.polish === undefined
      ? {}
      : { polish: parts.polish, testsRewritten: parts.testsRewritten ?? [] }),
  };
}

export function buildReport(parts: ReportParts): MigrationReport {
  const problems: string[] = [];
  const sorted = [...parts.sites].toSorted((a, b) =>
    firstDifference(compare(a.file, b.file), a.line - b.line, a.column - b.column),
  );
  const known = new Set(parts.files.map((entry) => entry.file));
  const byFile = new Map<string, SiteRecord[]>();
  for (const site of sorted) {
    const row = parts.mapping[site.key];
    problems.push(...siteProblems(site, row, known));
    byFile.set(site.file, [...(byFile.get(site.file) ?? []), recordOf(site, row)]);
  }
  const files = fileRecords(parts.files, byFile);
  const sites = files.flatMap((file) => file.sites);
  return {
    schemaVersion: 1,
    tool: { name: '@better-effect/cli', ...parts.tool },
    startedAt: parts.startedAt,
    finishedAt: parts.finishedAt,
    mode: parts.mode,
    configHash: parts.configHash,
    project: parts.project,
    summary: summaryOf(files, sites, parts.repairRounds),
    dependencies: parts.dependencies,
    generated: parts.generated,
    files,
    check: parts.check,
    ...optionalSections(parts),
    idempotentMarks: [...(parts.idempotentMarks ?? [])].toSorted((a, b) =>
      firstDifference(compare(a.file, b.file), a.line - b.line),
    ),
    problems,
    exitCode: problems.length > 0 ? 7 : parts.check.exitCode,
  };
}

function sumOf(counts: Readonly<Record<string, number>>): number {
  return Object.values(counts).reduce((total, value) => total + value, 0);
}

export function validateReport(report: MigrationReport): readonly string[] {
  const faults: string[] = [];
  const sites = report.files.flatMap((file) => file.sites);
  for (const site of sites) {
    if (site.row.id === '') faults.push(`site ${site.id}: empty row id`);
    if (site.group === '') faults.push(`site ${site.id}: empty group`);
    if (!CONFIDENCES.includes(site.confidence)) faults.push(`site ${site.id}: bad confidence`);
    if (!OUTCOMES.includes(site.outcome)) faults.push(`site ${site.id}: bad outcome`);
  }
  const { summary } = report;
  const expected: readonly [string, number, number][] = [
    ['files', summary.files, report.files.length],
    ['sites', summary.sites, sites.length],
    ['byOutcome', sumOf(summary.byOutcome), sites.length],
    ['byConfidence', sumOf(summary.byConfidence), sites.length],
    ['byTarget', sumOf(summary.byTarget), sites.length],
    ['byGroup', sumOf(summary.byGroup), sites.length],
  ];
  for (const [name, actual, wanted] of expected) {
    if (actual !== wanted) {
      faults.push(`summary.${name} is ${String(actual)} but the report holds ${String(wanted)}`);
    }
  }
  return faults;
}

const plural = (count: number, one: string, many: string): string =>
  `${String(count)} ${count === 1 ? one : many}`;

function targetText(to: SiteRecord['to']): string {
  const place =
    to.module === undefined ? to.name : `${to.module}${to.name === undefined ? '' : `#${to.name}`}`;
  return place === undefined ? to.kind : `${to.kind} ${place}`;
}

const initial = (confidence: Confidence): string => confidence.charAt(0).toUpperCase();

const countsLine = (
  label: string,
  counts: Readonly<Record<string, number>>,
  keys: readonly string[],
): string => `${label} ${keys.map((key) => `${key} ${String(counts[key] ?? 0)}`).join(' · ')}`;

const listOrDash = (items: readonly string[]): string =>
  items.length === 0 ? '-' : items.join(', ');

interface SiteEntry {
  readonly file: string;
  readonly site: SiteRecord;
}

function polishLines(report: MigrationReport): string[] {
  const { polish } = report;
  if (polish === undefined) return [];
  return [
    `Polish loop ${polish.harness} ${polish.harnessVersion}: ${plural(polish.rounds.length, 'round', 'rounds')}, stopped because ${polish.stoppedBecause}, assertions ${polish.assertionsUnchanged ? 'unchanged' : 'changed'} · tests rewritten ${String((report.testsRewritten ?? []).length)}`,
  ];
}

function summaryLines(report: MigrationReport): string[] {
  const { summary } = report;
  const semantics = Object.entries(summary.semantics).map(
    ([id, count]) => `${id} ×${String(count)}`,
  );
  return [
    '# be-codemod migration report',
    `Mode ${report.mode} · tool ${report.tool.name} ${report.tool.version} · mappings ${report.tool.mappingsHash} · ${report.startedAt} · git ${report.project.gitBefore} → ${report.project.gitAfter ?? '(working tree)'}`,
    '',
    '## Summary',
    `Files ${String(summary.files)} (changed ${String(summary.filesChanged)}) · sites ${String(summary.sites)}`,
    countsLine('Outcome', summary.byOutcome, OUTCOMES),
    countsLine('Confidence', summary.byConfidence, CONFIDENCES),
    countsLine('Target', summary.byTarget, TARGETS),
    `Semantic rules applied ${listOrDash(semantics)}`,
    `Check ${report.check.clean ? 'clean' : 'not clean'} (${plural(report.check.findings.length, 'finding', 'findings')}) · repair rounds ${String(summary.repairRounds)}`,
    ...(report.spansNote === undefined ? [] : [report.spansNote]),
    ...(report.repairNote === undefined ? [] : [report.repairNote]),
    ...polishLines(report),
    '',
  ];
}

const TOOLING_LABELS: Readonly<Record<ToolingChange['kind'], string>> = Object.freeze({
  'script-removed': 'script removed',
  'script-changed': 'script changed',
  'script-left': 'script left for review',
  'tsconfig-plugin-removed': 'tsconfig plugin removed',
});

function toolingLines(tooling: readonly ToolingChange[]): string[] {
  if (tooling.length === 0) return [];
  return [
    'Tooling:',
    ...tooling.map((entry) => {
      const detail = entry.after === undefined ? entry.before : `${entry.before} -> ${entry.after}`;
      return `- ${TOOLING_LABELS[entry.kind]}: ${entry.file} ${entry.name} (${detail}): ${entry.reason}`;
    }),
  ];
}

function dependencyLines({ dependencies }: MigrationReport): string[] {
  const kept = dependencies.kept ?? [];
  const moved = dependencies.moved ?? [];
  return [
    '## Dependencies',
    `Added: ${listOrDash(dependencies.added.map((dep) => `${dep.name} ${dep.version}`))}`,
    `Removed: ${listOrDash(dependencies.removed.map((dep) => `${dep.name} ${dep.version}`))}`,
    ...moved.map((dep) => `Moved: ${dep.name} ${dep.from} → ${dep.to}`),
    ...(kept.length === 0 ? [] : [`Kept (still imported): ${kept.join(', ')}`]),
    ...toolingLines(dependencies.tooling ?? []),
    '',
  ];
}

function generatedLines({ generated }: MigrationReport): string[] {
  return [
    '## Generated',
    `Airlocks: ${listOrDash(generated.airlocks)}`,
    `Helpers: ${listOrDash(generated.helpers)}`,
    '',
  ];
}

const siteRow = (site: SiteRecord): string =>
  `| ${String(site.line)} | ${site.from.module}.${site.from.name} | ${targetText(site.to)} | ${site.row.ref} | ${site.group} | ${site.outcome} | ${initial(site.confidence)} | ${site.semantics.length === 0 ? '-' : site.semantics.join(', ')} |`;

function fileLines(report: MigrationReport): string[] {
  const lines = ['## Files'];
  for (const file of report.files) {
    if (file.sites.length === 0) continue;
    lines.push(
      `### ${file.file} (${plural(file.sites.length, 'site', 'sites')})`,
      '| Line | From | To | Row | Group | Outcome | Conf | Rules |',
      ...file.sites.map(siteRow),
      '',
    );
  }
  return lines;
}

function fallbackLines(sites: readonly SiteEntry[]): string[] {
  const fallbacks = sites.filter(({ site }) => site.fallback !== undefined);
  if (fallbacks.length === 0) return [];
  return [
    '## Fallbacks',
    ...fallbacks.map(
      ({ site }) => `- ${site.id} ${site.fallback?.kind ?? ''} ${site.fallback?.reason ?? ''}`,
    ),
    '',
  ];
}

function markLines({ idempotentMarks }: MigrationReport): string[] {
  return [
    '## Marked idempotent, not proven',
    ...(idempotentMarks.length === 0
      ? ['-']
      : idempotentMarks.map(
          (mark) =>
            `- ${mark.file}:${String(mark.line)} ${mark.op} · was \`${mark.oldRetry.replaceAll(/\s+/gu, ' ')}\``,
        )),
    '',
  ];
}

function decisionLines(sites: readonly SiteEntry[]): string[] {
  const decisions = [...new Set(sites.flatMap(({ site }) => site.decisions))].toSorted(compare);
  if (decisions.length === 0) return [];
  return ['## Decisions used (recommended, not decided)', decisions.join(', '), ''];
}

export function renderMarkdown(report: MigrationReport): string {
  const sites = report.files.flatMap((file) =>
    file.sites.map((site) => ({ file: file.file, site })),
  );
  return [
    ...summaryLines(report),
    ...benchmarkLines(report.harness),
    ...projectBenchLines(report.harness),
    ...dependencyLines(report),
    ...generatedLines(report),
    ...fileLines(report),
    ...fallbackLines(sites),
    ...markLines(report),
    ...decisionLines(sites),
  ].join('\n');
}

const finish = (text: string, filter?: (text: string) => string): string =>
  filter === undefined ? text : filter(text);

export const writeReport = (
  dir: string,
  report: MigrationReport,
  ports: Ports,
  scrub?: {
    readonly json: (text: string) => string;
    readonly markdown: (text: string) => string;
  },
): Op<{ readonly json: string; readonly markdown: string }> =>
  op('writeReport')(async (ctx): Promise<{ readonly json: string; readonly markdown: string }> => {
    const json = join(dir, REPORT_DIR, 'report.json');
    const markdown = join(dir, REPORT_DIR, 'report.md');
    await ctx.use(
      writeAtomic(ports, json, finish(`${JSON.stringify(report, null, 2)}\n`, scrub?.json)),
    );
    await ctx.use(writeAtomic(ports, markdown, finish(renderMarkdown(report), scrub?.markdown)));
    return { json, markdown };
  });
