/** The page of one spec. */
import path from 'node:path';
import type { EffectRef } from './api-map-links.ts';
import { byKey, cell, link, outcomeCounts, target, upgradeTable } from './api-map-markdown.ts';
import { ISSUES_URL, MAPPING_SOURCE, NO_MIGRATION, OUT_DIR, SPECS_DIR } from './api-map-model.ts';
import type {
  Decision,
  ExportInfo,
  ExportKind,
  Migration,
  PackageReport,
  Row,
  SpecEntry,
  UpgradeRow,
} from './api-map-model.ts';
import { countRows, counts } from './api-map-report.ts';

const hasFromEffect = (migration: Migration): boolean =>
  migration.upgrade.length > 0 || migration.docs.length > 0;

const kindText = (info: ExportInfo): string => info.kinds.join('+');

const site = (file: string, line: number, fromDir: string): string =>
  link(
    `${path.basename(file)}:${String(line)}`,
    `${path.relative(fromDir, file)}#L${String(line)}`,
  );

/** A link to a source file of main. It names no line, so a line that moves leaves the page current. */
const fileLink = (file: string, fromDir: string): string =>
  link(path.basename(file), path.relative(fromDir, file));

const partNote = ({ partOf }: SpecEntry): string =>
  partOf === undefined
    ? ''
    : ` (part of ${link(partOf, `${partOf}.md`)}, which counts the names this spec does not list)`;

const issueLinks = (issues: readonly number[] = []): string =>
  issues.map((issue) => link(`#${String(issue)}`, `${ISSUES_URL}/${String(issue)}`)).join(', ');

function decisionLinks(decisions: readonly Decision[] = []): string {
  return decisions
    .map((decision) => {
      const where = [
        decision.offset === undefined ? '' : `offset ${String(decision.offset)}`,
        decision.line === undefined ? '' : `line ${String(decision.line)}`,
      ].filter(Boolean);
      return link(decision.id, decision.url) + (where.length === 0 ? '' : ` (${where.join(', ')})`);
    })
    .join(', ');
}

function kindNote(row: Row): string {
  return row.spec !== undefined &&
    row.main !== undefined &&
    kindText(row.spec) !== kindText(row.main)
    ? `kind differs: spec ${kindText(row.spec)}, main ${kindText(row.main)}`
    : '';
}

const REPLACES_SHOWN = 4;
const USES_SHOWN = 12;

const refLink = (ref: EffectRef, fromDir: string, root: string): string => {
  const target = path.relative(fromDir, path.join(root, ref.page.split('#')[0] ?? ''));
  return link(`\`${ref.label}\``, `${target}#${ref.page.split('#')[1] ?? ''}`);
};

/** Effect exports that become this export: from the conversion bundles, plus the names a mapping row introduces. */
export function refsOf(
  name: string,
  pkg: string | undefined,
  migration: Migration,
): readonly EffectRef[] {
  const found = (pkg === undefined ? undefined : migration.links.get(pkg)?.get(name)) ?? [];
  const labels = new Set(found.map((ref) => ref.label));
  const mapped = migration.upgrade
    .filter((row) => row.target === pkg && row.introduces.includes(name) && !labels.has(row.key))
    .map((row): EffectRef => ({
      label: row.key,
      page: `${OUT_DIR}/upgrade.md`,
      disposition: row.outcome,
      primary: true,
    }));
  return [...found, ...mapped];
}

/** The column "From Effect": the Effect exports that become this export, then a count of those that only use it. */
function replacesOf(refs: readonly EffectRef[], fromDir: string, root: string): string {
  const primary = refs.filter((ref) => ref.primary);
  const uses = refs.length - primary.length;
  const shown = primary.slice(0, REPLACES_SHOWN).map((ref) => refLink(ref, fromDir, root));
  const more =
    primary.length > REPLACES_SHOWN ? [`${String(primary.length - REPLACES_SHOWN)} more`] : [];
  const used = uses === 0 ? [] : [`used in ${String(uses)} more`];
  return [...shown, ...more, ...used].join(', ');
}

function renderRow(row: Row, report: PackageReport, root: string, migration: Migration): string {
  const fromDir = path.join(root, OUT_DIR);
  const specCell =
    row.spec === undefined
      ? ''
      : site(path.join(root, SPECS_DIR, report.entry.spec), row.spec.line, fromDir);
  const mainCell =
    row.main === undefined
      ? 'no'
      : `${kindText(row.main)} ${fileLink(path.join(root, row.main.file), fromDir)}`;
  const notes = [kindNote(row), row.tracking.notes ?? ''].filter(Boolean).join('; ');
  const shown = row.spec ?? row.main;
  const cells = [
    row.name,
    shown === undefined ? '' : kindText(shown),
    specCell,
    mainCell,
    ...(hasFromEffect(migration)
      ? [replacesOf(refsOf(row.name, report.entry.pkg, migration), fromDir, root)]
      : []),
    issueLinks(row.tracking.issues),
    decisionLinks(row.tracking.decisions),
    notes,
  ];
  return cells.map(cell).reduce((line, text) => `${line} ${text} |`, '|');
}

/** Table order and headings: a combined export (function+interface) sits in the first of its kinds listed here. */
const KIND_GROUPS: readonly (readonly [ExportKind, string])[] = [
  ['function', 'Functions'],
  ['class', 'Classes'],
  ['const', 'Constants'],
  ['enum', 'Enums'],
  ['namespace', 'Namespaces'],
  ['interface', 'Interfaces'],
  ['type', 'Types'],
  ['other', 'Other'],
];

function groupOf(row: Row): ExportKind {
  const kinds = (row.spec ?? row.main)?.kinds ?? [];
  return KIND_GROUPS.find(([kind]) => kinds.includes(kind))?.[0] ?? 'other';
}

const statusCounts = (rows: readonly Row[]): string => {
  const { built, missing, extra } = countRows(rows);
  return `built ${String(built)}, missing ${String(missing)}, extra ${String(extra)}`;
};

interface KindGroup {
  readonly title: string;
  readonly rows: readonly Row[];
}

function kindGroups(report: PackageReport): readonly KindGroup[] {
  return KIND_GROUPS.map(([kind, title]) => ({
    title,
    rows: report.rows.filter((row) => groupOf(row) === kind),
  })).filter((group) => group.rows.length > 0);
}

function kindSummary(groups: readonly KindGroup[]): string[] {
  return groups.length === 0
    ? []
    : [
        '',
        '| Kind | Exports | Built | Missing | Extra |',
        '| --- | --- | --- | --- | --- |',
        ...groups.map((group) => {
          const { built, missing, extra } = countRows(group.rows);
          return `| ${link(group.title, `#${group.title.toLowerCase()}`)} | ${String(group.rows.length)} | ${String(built)} | ${String(missing)} | ${String(extra)} |`;
        }),
      ];
}

function kindTable(
  group: KindGroup,
  report: PackageReport,
  root: string,
  migration: Migration,
): string[] {
  const withReplaces = hasFromEffect(migration);
  return [
    '',
    `## ${group.title}`,
    '',
    `${String(group.rows.length)} exports: ${statusCounts(group.rows)}.`,
    '',
    `| Export | Kind | Spec | On main |${withReplaces ? ' From Effect |' : ''} Issues | Decisions | Notes |`,
    `| --- | --- | --- | --- |${withReplaces ? ' --- |' : ''} --- | --- | --- |`,
    ...group.rows.map((row) => renderRow(row, report, root, migration)),
  ];
}

/** Every Effect export that leads to an export of this page, in full (the column shows the first few). */
function fromEffectSection(report: PackageReport, root: string, migration: Migration): string[] {
  const fromDir = path.join(root, OUT_DIR);
  const rows = report.rows
    .map((row) => ({ name: row.name, refs: refsOf(row.name, report.entry.pkg, migration) }))
    .filter((row) => row.refs.length > 0);
  if (rows.length === 0) {
    return [];
  }
  const join = (refs: readonly EffectRef[], limit: number): string => {
    const shown = refs.slice(0, limit).map((ref) => refLink(ref, fromDir, root));
    return refs.length > limit
      ? [...shown, `and ${String(refs.length - limit)} more`].join(', ')
      : shown.join(', ');
  };
  return [
    '',
    '## From Effect',
    '',
    `${String(rows.length)} exports of this page are written in the replacement of an Effect export. "Becomes" lists the Effect exports whose replacement is this export (first name of the replacement text); "Used in" lists those that only use it. Source: the conversion bundles, see [migration pages](../migration/exports/README.md).`,
    '',
    '| Export | Becomes (Effect exports) | Used in the replacement of |',
    '| --- | --- | --- |',
    ...rows.map((row) =>
      [
        row.name,
        join(
          row.refs.filter((ref) => ref.primary),
          100,
        ),
        join(
          row.refs.filter((ref) => !ref.primary),
          USES_SHOWN,
        ),
      ]
        .map(cell)
        .reduce((line, text) => `${line} ${text} |`, '|'),
    ),
  ];
}

/** Upgrade rows shown on a page: those that target its package, on the page of the package root only. */
function upgradeRowsOf(report: PackageReport, migration: Migration): readonly UpgradeRow[] {
  const { pkg, subpath = '.', partOf } = report.entry;
  return pkg === undefined || subpath !== '.' || partOf !== undefined
    ? []
    : migration.upgrade.filter((row) => row.target === pkg).sort(byKey);
}

function upgradeSection(upgrade: readonly UpgradeRow[]): string[] {
  return upgrade.length === 0
    ? []
    : [
        '',
        '## Upgrade from Effect',
        '',
        `${String(upgrade.length)} Effect APIs are rewritten into this package by \`better-effect upgrade\` (${outcomeCounts(upgrade)}). Source: \`${MAPPING_SOURCE}\`. Full list across packages: ${link('upgrade.md', 'upgrade.md')}.`,
        '',
        ...upgradeTable(upgrade),
      ];
}

export function renderPackage(
  report: PackageReport,
  root: string,
  migration: Migration = NO_MIGRATION,
): string {
  const total = counts(report);
  const upgrade = upgradeRowsOf(report, migration);
  const groups = kindGroups(report);
  const lines = [
    `# ${report.entry.key}`,
    '',
    'Generated by `tools/scripts/api-map.ts`; do not edit. Drive is the master of decisions.',
    '',
    `Spec: ${link(report.entry.spec, `../architecture/specs/api-sources/${report.entry.spec}`)}. Main: ${target(report.entry)}${partNote(report.entry)}${
      report.absent === undefined ? '' : ` (${report.absent})`
    }.`,
    `Built ${String(total.built)}, missing ${String(total.missing)}, extra ${String(total.extra)}.`,
    ...kindSummary(groups),
    ...(upgrade.length === 0
      ? []
      : [
          '',
          `Upgrade from Effect: ${String(upgrade.length)} APIs, see ${link('Upgrade from Effect', '#upgrade-from-effect')}.`,
        ]),
    ...groups.flatMap((group) => kindTable(group, report, root, migration)),
    ...fromEffectSection(report, root, migration),
    ...upgradeSection(upgrade),
    ...(report.unknownTracking.length === 0
      ? []
      : [
          '',
          `Tracking entries without an export: ${report.unknownTracking.map((name) => `\`${name}\``).join(', ')}`,
        ]),
  ];
  return `${lines.join('\n')}\n`;
}
