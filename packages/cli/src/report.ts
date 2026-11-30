import { join } from 'node:path';
import { writeAtomic } from './atomic-write.ts';
import type { Ports } from './ports.ts';
import type { PolishResult, TestRewrite } from './polish.ts';
import type { CheckResult, IdempotentMark } from './types.ts';

/** How a site was decided. */
export type SiteOutcome = 'exact' | 'inferred' | 'defaulted' | 'fallback';

/** How sure we are that behaviour is preserved. */
export type Confidence = 'high' | 'medium' | 'low';

/** What a rewritten use became. */
export type TargetKind =
  | 'native'
  | 'better-effect'
  | 'added-package'
  | 'byo-package'
  | 'airlock'
  | 'generated'
  | 'deleted';

/** Group of a site whose mapping entry is missing. */
export const UNKNOWN_GROUP = 'unknown';

/** Folder (relative to the project root) that holds `report.json` and `report.md`. */
export const REPORT_DIR = 'be-migration';

/** The mapping facts the report needs per entry (a structural view of a lint mapping entry). */
export interface MappingRow {
  readonly group: string;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  readonly semantics: readonly string[];
  readonly decisions: readonly string[];
  /** Package that provides the replacement (`@better-effect/core`, `platform`, ...); absent when the row names none. */
  readonly target?: string;
  /** Names the rewrite introduces into the file. */
  readonly introduces?: readonly string[];
  /** Ledger row id and ref, for example `packages/effect/Effect#sleep` and `C08:10`. */
  readonly row: { readonly id: string; readonly ref: string };
}

/** One rewritten or reported use, as the codemod saw it. */
export interface SiteInput {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly from: { readonly module: string; readonly name: string };
  readonly to: { readonly kind: TargetKind; readonly module?: string; readonly name?: string };
  /** Mapping key, for example `Effect.sleep`. */
  readonly key: string;
  /** Set when the site could only be handled by a fallback. */
  readonly fallback?: { readonly kind: 'F1' | 'F2' | 'F3'; readonly reason: string };
}

/** One site of the report (migration-automatic section 5.1). */
export interface SiteRecord {
  /** `<file>:<line>:<column>`. */
  readonly id: string;
  readonly line: number;
  readonly column: number;
  readonly from: { readonly module: string; readonly name: string };
  readonly to: { readonly kind: TargetKind; readonly module?: string; readonly name?: string };
  readonly row: { readonly id: string; readonly ref: string };
  readonly group: string;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  readonly semantics: readonly string[];
  readonly decisions: readonly string[];
  readonly fallback?: { readonly kind: 'F1' | 'F2' | 'F3'; readonly reason: string };
}

/** One file of the report. */
export interface FileRecord {
  readonly file: string;
  readonly changed: boolean;
  readonly sha256Before: string;
  readonly sha256After: string;
  readonly sites: readonly SiteRecord[];
}

/** One package added to `package.json`, with the facts the report prints. */
export interface DependencyRecord {
  readonly name: string;
  readonly version: string;
  readonly licence: string;
  readonly published: string;
  readonly dev: boolean;
  readonly area: string;
  readonly sites: number;
  readonly verifiedAt: string;
  readonly effectFree: true;
}

/** The report (JSON source of the Markdown). */
export interface MigrationReport {
  readonly schemaVersion: 1;
  readonly tool: {
    readonly name: '@better-effect/cli';
    readonly version: string;
    readonly mappingsHash: string;
  };
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly mode: 'default' | 'byo';
  readonly configHash: string;
  readonly project: {
    readonly root: string;
    readonly tsconfig: string;
    readonly gitBefore: string;
    readonly gitAfter?: string;
  };
  readonly summary: {
    readonly files: number;
    readonly filesChanged: number;
    readonly sites: number;
    readonly byOutcome: Readonly<Record<SiteOutcome, number>>;
    readonly byConfidence: Readonly<Record<Confidence, number>>;
    readonly byTarget: Readonly<Record<TargetKind, number>>;
    readonly byGroup: Readonly<Record<string, number>>;
    readonly semantics: Readonly<Record<string, number>>;
    readonly repairRounds: number;
  };
  readonly dependencies: {
    readonly added: readonly DependencyRecord[];
    readonly removed: readonly { readonly name: string; readonly version: string }[];
    /** Effect packages kept because migrated sources still import them; absent when none. */
    readonly kept?: readonly string[];
  };
  readonly generated: {
    readonly airlocks: readonly string[];
    readonly helpers: readonly string[];
    readonly policies?: string;
  };
  readonly files: readonly FileRecord[];
  readonly check: CheckResult;
  /** The harness result (shape owned by the bench stages), when the harness ran. */
  readonly harness?: Readonly<Record<string, unknown>>;
  /** The polish loop result; present only when the loop ran. */
  readonly polish?: PolishResult;
  /** Tests the polish loop rewrote because they were tied to old internals; present with `polish`. */
  readonly testsRewritten?: readonly TestRewrite[];
  /** Every `idempotent(...)` the codemod wrote, ordered by file then line (SP-17). */
  readonly idempotentMarks: readonly IdempotentMark[];
  /** Faults of the report itself (a site without a mapping entry, a missing field); empty when valid. */
  readonly problems: readonly string[];
  /** 7 when `problems` is not empty, else the check's exit code. */
  readonly exitCode: number;
}

/** Everything the stages hand over. */
export interface ReportParts {
  readonly tool: { readonly version: string; readonly mappingsHash: string };
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly mode: 'default' | 'byo';
  readonly configHash: string;
  readonly project: MigrationReport['project'];
  /** Every scanned file with its hashes. */
  readonly files: readonly {
    readonly file: string;
    readonly sha256Before: string;
    readonly sha256After: string;
  }[];
  readonly sites: readonly SiteInput[];
  /** Mapping facts by key. */
  readonly mapping: Readonly<Record<string, MappingRow>>;
  readonly dependencies: MigrationReport['dependencies'];
  readonly generated: MigrationReport['generated'];
  readonly repairRounds: number;
  readonly check: CheckResult;
  readonly harness?: Readonly<Record<string, unknown>>;
  readonly polish?: PolishResult;
  readonly testsRewritten?: readonly TestRewrite[];
  /** Marks the codemod wrote; absent means none. */
  readonly idempotentMarks?: readonly IdempotentMark[];
}

const OUTCOMES: readonly SiteOutcome[] = ['exact', 'inferred', 'defaulted', 'fallback'];
const CONFIDENCES: readonly Confidence[] = ['high', 'medium', 'low'];
const TARGETS: readonly TargetKind[] = [
  'native',
  'better-effect',
  'added-package',
  'byo-package',
  'airlock',
  'generated',
  'deleted',
];

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Counts of `keys` in `values`, every key present (0 when absent). */
function countBy<K extends string>(keys: readonly K[], values: readonly K[]): Record<K, number> {
  const counts = Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;
  for (const value of values) counts[value] += 1;
  return counts;
}

/** Counts of arbitrary labels, keys in sorted order. */
function tally(values: readonly string[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([a], [b]) => compare(a, b)));
}

/** Builds the report: sites joined with their mapping rows, sorted by file, line, column; counts filled. */
export function buildReport(parts: ReportParts): MigrationReport {
  const problems: string[] = [];
  const sorted = [...parts.sites].sort(
    (a, b) => compare(a.file, b.file) || a.line - b.line || a.column - b.column,
  );
  const known = new Set(parts.files.map((entry) => entry.file));
  const byFile = new Map<string, SiteRecord[]>();
  for (const site of sorted) {
    const id = `${site.file}:${String(site.line)}:${String(site.column)}`;
    const row = parts.mapping[site.key];
    if (row === undefined) problems.push(`site ${id}: no mapping entry for \`${site.key}\``);
    if (!known.has(site.file)) problems.push(`site ${id}: file is not in the scanned files`);
    const record: SiteRecord = {
      id,
      line: site.line,
      column: site.column,
      from: site.from,
      to: site.to,
      row: row?.row ?? { id: site.key, ref: '' },
      group: row?.group ?? UNKNOWN_GROUP,
      outcome: site.fallback === undefined ? (row?.outcome ?? 'defaulted') : 'fallback',
      confidence: row?.confidence ?? 'low',
      semantics: row?.semantics ?? [],
      decisions: row?.decisions ?? [],
      ...(site.fallback === undefined ? {} : { fallback: site.fallback }),
    };
    byFile.set(site.file, [...(byFile.get(site.file) ?? []), record]);
  }
  const listed = parts.files.map((entry) => entry.file);
  const unlisted = [...byFile.keys()].filter((file) => !known.has(file));
  const hashes = new Map(parts.files.map((entry) => [entry.file, entry] as const));
  const files: FileRecord[] = [...listed, ...unlisted].sort(compare).map((file) => ({
    file,
    changed: (hashes.get(file)?.sha256Before ?? '') !== (hashes.get(file)?.sha256After ?? ''),
    sha256Before: hashes.get(file)?.sha256Before ?? '',
    sha256After: hashes.get(file)?.sha256After ?? '',
    sites: byFile.get(file) ?? [],
  }));
  const sites = files.flatMap((file) => file.sites);
  return {
    schemaVersion: 1,
    tool: { name: '@better-effect/cli', ...parts.tool },
    startedAt: parts.startedAt,
    finishedAt: parts.finishedAt,
    mode: parts.mode,
    configHash: parts.configHash,
    project: parts.project,
    summary: {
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
      repairRounds: parts.repairRounds,
    },
    dependencies: parts.dependencies,
    generated: parts.generated,
    files,
    check: parts.check,
    ...(parts.harness === undefined ? {} : { harness: parts.harness }),
    ...(parts.polish === undefined
      ? {}
      : { polish: parts.polish, testsRewritten: parts.testsRewritten ?? [] }),
    idempotentMarks: [...(parts.idempotentMarks ?? [])].sort(
      (a, b) => compare(a.file, b.file) || a.line - b.line,
    ),
    problems,
    exitCode: problems.length > 0 ? 7 : parts.check.exitCode,
  };
}

function sumOf(counts: Readonly<Record<string, number>>): number {
  return Object.values(counts).reduce((total, value) => total + value, 0);
}

/** Lists the faults of a report (empty when valid): a site without row id, group or confidence, a count that does not add up. */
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

/** Renders the Markdown from the report only. */
export function renderMarkdown(report: MigrationReport): string {
  const { summary, dependencies } = report;
  const sites = report.files.flatMap((file) =>
    file.sites.map((site) => ({ file: file.file, site })),
  );
  const semantics = Object.entries(summary.semantics).map(
    ([id, count]) => `${id} ×${String(count)}`,
  );
  const added = dependencies.added.map((dep) => `${dep.name} ${dep.version}`);
  const removed = dependencies.removed.map((dep) => `${dep.name} ${dep.version}`);
  const lines = [
    '# be-codemod migration report',
    `Mode ${report.mode} · tool ${report.tool.name} ${report.tool.version} · mappings ${report.tool.mappingsHash} · ${report.startedAt} · git ${report.project.gitBefore} → ${report.project.gitAfter ?? '(working tree)'}`,
    '',
    '## Summary',
    `Files ${String(summary.files)} (changed ${String(summary.filesChanged)}) · sites ${String(summary.sites)}`,
    countsLine('Outcome', summary.byOutcome, OUTCOMES),
    countsLine('Confidence', summary.byConfidence, CONFIDENCES),
    countsLine('Target', summary.byTarget, TARGETS),
    `Semantic rules applied ${semantics.length === 0 ? '-' : semantics.join(', ')}`,
    `Check ${report.check.clean ? 'clean' : 'not clean'} (${plural(report.check.findings.length, 'finding', 'findings')}) · repair rounds ${String(summary.repairRounds)}`,
    ...(report.polish === undefined
      ? []
      : [
          `Polish loop ${report.polish.harness} ${report.polish.harnessVersion}: ${plural(report.polish.rounds.length, 'round', 'rounds')}, stopped because ${report.polish.stoppedBecause}, assertions ${report.polish.assertionsUnchanged ? 'unchanged' : 'changed'} · tests rewritten ${String((report.testsRewritten ?? []).length)}`,
        ]),
    '',
    '## Dependencies',
    `Added: ${added.length === 0 ? '-' : added.join(', ')}`,
    `Removed: ${removed.length === 0 ? '-' : removed.join(', ')}`,
    ...(dependencies.kept === undefined || dependencies.kept.length === 0
      ? []
      : [`Kept (still imported): ${dependencies.kept.join(', ')}`]),
    '',
    '## Generated',
    `Airlocks: ${report.generated.airlocks.length === 0 ? '-' : report.generated.airlocks.join(', ')}`,
    `Helpers: ${report.generated.helpers.length === 0 ? '-' : report.generated.helpers.join(', ')}`,
    '',
    '## Files',
  ];
  for (const file of report.files) {
    if (file.sites.length === 0) continue;
    lines.push(
      `### ${file.file} (${plural(file.sites.length, 'site', 'sites')})`,
      '| Line | From | To | Row | Group | Outcome | Conf | Rules |',
    );
    for (const site of file.sites) {
      lines.push(
        `| ${String(site.line)} | ${site.from.module}.${site.from.name} | ${targetText(site.to)} | ${site.row.ref} | ${site.group} | ${site.outcome} | ${initial(site.confidence)} | ${site.semantics.length === 0 ? '-' : site.semantics.join(', ')} |`,
      );
    }
    lines.push('');
  }
  const fallbacks = sites.filter(({ site }) => site.fallback !== undefined);
  if (fallbacks.length > 0) {
    lines.push('## Fallbacks');
    for (const { site } of fallbacks) {
      lines.push(`- ${site.id} ${site.fallback?.kind ?? ''} ${site.fallback?.reason ?? ''}`);
    }
    lines.push('');
  }
  lines.push(
    '## Marked idempotent, not proven',
    ...(report.idempotentMarks.length === 0
      ? ['-']
      : report.idempotentMarks.map(
          (mark) =>
            `- ${mark.file}:${String(mark.line)} ${mark.op} · was \`${mark.oldRetry.replace(/\s+/gu, ' ')}\``,
        )),
    '',
  );
  const decisions = [...new Set(sites.flatMap(({ site }) => site.decisions))].sort(compare);
  if (decisions.length > 0) {
    lines.push('## Decisions used (recommended, not decided)', decisions.join(', '), '');
  }
  return lines.join('\n');
}

/** Writes `be-migration/report.json` and `be-migration/report.md` below `dir`; resolves with the two paths. */
export async function writeReport(
  dir: string,
  report: MigrationReport,
  ports: Ports,
): Promise<{ readonly json: string; readonly markdown: string }> {
  const json = join(dir, REPORT_DIR, 'report.json');
  const markdown = join(dir, REPORT_DIR, 'report.md');
  await writeAtomic(ports, json, `${JSON.stringify(report, null, 2)}\n`);
  await writeAtomic(ports, markdown, renderMarkdown(report));
  return { json, markdown };
}
