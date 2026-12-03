import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import type { EffectRef, Links } from './api-map-links.ts';
import { buildLinks } from './api-map-links.ts';
import type { ModuleDoc } from './render-export-migration.ts';
import { parseBundle, readBundles } from './render-export-migration.ts';

export type ExportKind =
  | 'class'
  | 'function'
  | 'const'
  | 'namespace'
  | 'enum'
  | 'interface'
  | 'type'
  | 'other';
export type RowStatus = 'built' | 'missing' | 'extra';

export interface ExportInfo {
  readonly name: string;
  readonly kinds: readonly ExportKind[];
  /** Declaration site: workspace-relative file and 1-based line. */
  readonly file: string;
  readonly line: number;
}

export interface Decision {
  readonly id: string;
  readonly url: string;
  readonly offset?: number;
  readonly line?: number;
}
export interface TrackingEntry {
  readonly issues?: readonly number[];
  readonly decisions?: readonly Decision[];
  readonly notes?: string;
}
export type Tracking = Readonly<Record<string, Readonly<Record<string, TrackingEntry>>>>;

/** A spec file and the package entry it describes; `pkg` is undefined when no package exists yet. */
export interface SpecEntry {
  readonly key: string;
  readonly spec: string;
  readonly pkg?: string;
  readonly subpath?: string;
  /**
   * Key of the spec that covers the whole package entry; names on main that this spec does not
   * list are counted on that page.
   */
  readonly partOf?: string;
}

export interface Row {
  readonly name: string;
  readonly status: RowStatus;
  readonly spec?: ExportInfo;
  readonly main?: ExportInfo;
  readonly tracking: TrackingEntry;
}
export interface PackageReport {
  readonly entry: SpecEntry;
  /** Why nothing is compared although a package is named (missing package or subpath not in "exports"). */
  readonly absent?: string;
  readonly rows: readonly Row[];
  readonly unknownTracking: readonly string[];
}

/** One Effect API and what the upgrade writes for it (structurally the lint plugin's `MappingEntry`). */
export interface UpgradeRow {
  readonly key: string;
  readonly target: string;
  readonly replacement: string;
  readonly introduces: readonly string[];
  readonly outcome: string;
  readonly confidence: string;
  readonly fix: string;
  readonly group: string;
  readonly anchor: string;
  readonly deviations: readonly string[];
  readonly decisions: readonly string[];
}

/** What the adopt path (plain TypeScript to better-effect) has today: rules of the adopt preset in the lint catalogue. */
export interface AdoptInfo {
  readonly rules: readonly string[];
}

/** Migration data: upgrade rows (Effect to better-effect) and the adopt preset. */
export interface Migration {
  readonly upgrade: readonly UpgradeRow[];
  readonly adopt: AdoptInfo;
  /** Modules of the conversion bundles: every Effect export and its replacement text. */
  readonly docs: readonly ModuleDoc[];
  /** Effect exports per better-effect export; built by `generate` from `docs` and the export lists. */
  readonly links: Links;
}

export const NO_MIGRATION: Migration = {
  upgrade: [],
  adopt: { rules: [] },
  docs: [],
  links: new Map(),
};

const hasFromEffect = (m: Migration): boolean => m.upgrade.length > 0 || m.docs.length > 0;

export const SPECS_DIR = 'docs/architecture/specs/api-sources';
export const OUT_DIR = 'docs/api-map';
export const ISSUES_URL = 'https://github.com/better-effect/effect/issues';
export const MAPPING_SOURCE = 'packages/lint/src/mapping.ts';
export const CATALOGUE_SOURCE = 'packages/lint/src/catalogue.ts';
/** Conversion bundles (mirror of the Drive folder), relative to the repository root. */
const BUNDLES_DIR = 'docs/architecture/conversion';
export const GUIDE_PATH = '../migration/effect-to-better-effect.md';
/** Adopt issues: the preset, the command, the release eval. */
export const ADOPT_ISSUES: readonly number[] = [320, 321, 369, 397];

const entry = (key: string, pkg: string, subpath = '.'): SpecEntry => ({
  key,
  spec: `${key}.d.ts`,
  pkg,
  subpath,
});
/**
 * Read from each package.json "exports": on main only the "." entry of core exists, so core/shim
 * resolves to "no entry". core-types lists part of the root entry, which has no subpath of its own
 * (DL-166). codemod, config, stream and otel have no package at all.
 */
export const SPEC_MAP: readonly SpecEntry[] = [
  entry('core', '@better-effect/core'),
  entry('core-shim', '@better-effect/core', './shim'),
  { ...entry('core-types', '@better-effect/core'), partOf: 'core' },
  ...['schedule', 'cache', 'wire', 'test', 'schema', 'sync', 'lint'].map((name) =>
    entry(name, `@better-effect/${name}`),
  ),
  ...['codemod', 'config', 'stream', 'otel'].map((key) => ({ key, spec: `${key}.d.ts` })),
];

const COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  customConditions: ['@better-effect/source'],
  allowImportingTsExtensions: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
};

const KIND_FLAGS: readonly (readonly [ExportKind, ts.SymbolFlags])[] = [
  ['class', ts.SymbolFlags.Class],
  ['function', ts.SymbolFlags.Function],
  ['const', ts.SymbolFlags.Variable],
  ['namespace', ts.SymbolFlags.Module],
  ['enum', ts.SymbolFlags.Enum],
  ['interface', ts.SymbolFlags.Interface],
  ['type', ts.SymbolFlags.TypeAlias],
];

/** Exports of each file from the TypeScript program: re-exports and `export type` are resolved, nothing is grepped. */
export function listExports(
  files: readonly string[],
  root: string,
): ReadonlyMap<string, readonly ExportInfo[]> {
  const program = ts.createProgram([...files], COMPILER_OPTIONS);
  const checker = program.getTypeChecker();
  const result = new Map<string, readonly ExportInfo[]>();
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (source === undefined) {
      throw new Error(`cannot read ${path.relative(root, file)}`);
    }
    const moduleSymbol = checker.getSymbolAtLocation(source);
    const exported = moduleSymbol === undefined ? [] : checker.getExportsOfModule(moduleSymbol);
    result.set(
      file,
      exported.map((symbol): ExportInfo => {
        const resolved =
          symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        const kinds = KIND_FLAGS.filter(([, flag]) => resolved.flags & flag).map(([kind]) => kind);
        const node = resolved.declarations?.[0] ?? symbol.declarations?.[0];
        const where = node?.getSourceFile();
        return {
          name: symbol.name,
          kinds: kinds.length > 0 ? kinds : ['other'],
          file: where === undefined ? '' : path.relative(root, where.fileName),
          line:
            node === undefined || where === undefined
              ? 0
              : where.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        };
      }),
    );
  }
  return result;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parses tracking.json: an empty file is an empty map, a malformed one is rejected. */
export function parseTracking(text: string): Tracking {
  if (text.trim() === '') {
    return {};
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('invalid tracking.json: not valid JSON');
  }
  if (!isRecord(data)) {
    throw new Error('invalid tracking.json: expected an object');
  }
  const result: Record<string, Record<string, TrackingEntry>> = {};
  for (const [key, exported] of Object.entries(data)) {
    if (!isRecord(exported) || Object.values(exported).some((value) => !isRecord(value))) {
      throw new Error(`invalid tracking.json: "${key}" must map export names to objects`);
    }
    result[key] = exported as Record<string, TrackingEntry>;
  }
  return result;
}

/** The source file of a package entry from package.json "exports", or why there is none. */
export function resolveMainEntry(
  packageDir: string,
  subpath: string,
): { readonly file?: string; readonly absent?: string } {
  const manifest: unknown = JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
  const exportsField = isRecord(manifest) ? manifest['exports'] : undefined;
  const target = isRecord(exportsField) ? exportsField[subpath] : undefined;
  const file = isRecord(target)
    ? [target['@better-effect/source'], target['types'], target['default']].find(
        (value) => typeof value === 'string',
      )
    : target;
  if (typeof file !== 'string') {
    return { absent: `package.json "exports" has no "${subpath}" entry` };
  }
  return { file: path.resolve(packageDir, file) };
}

const kindText = (info: ExportInfo): string => info.kinds.join('+');
const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function buildReport(
  spec: SpecEntry,
  specExports: readonly ExportInfo[],
  mainExports: readonly ExportInfo[] | undefined,
  tracking: Tracking,
  absent?: string,
): PackageReport {
  const tracked = tracking[spec.key] ?? {};
  const mainByName = new Map((mainExports ?? []).map((info) => [info.name, info]));
  const specNames = new Set(specExports.map((info) => info.name));
  const row = (name: string, status: RowStatus, specInfo?: ExportInfo, main?: ExportInfo): Row => ({
    name,
    status,
    ...(specInfo === undefined ? {} : { spec: specInfo }),
    ...(main === undefined ? {} : { main }),
    tracking: tracked[name] ?? {},
  });
  const rows = [
    ...specExports.map((info) => {
      const found = mainByName.get(info.name);
      return found === undefined
        ? row(info.name, 'missing', info)
        : row(info.name, 'built', info, found);
    }),
    // The spec of a part is not the whole entry: its other names are counted on the whole's page.
    ...(spec.partOf === undefined ? (mainExports ?? []) : [])
      .filter((info) => !specNames.has(info.name))
      .map((info) => row(info.name, 'extra', undefined, info)),
  ];
  const order: Readonly<Record<RowStatus, number>> = { missing: 0, extra: 1, built: 2 };
  rows.sort((a, b) => order[a.status] - order[b.status] || byName(a.name, b.name));
  const known = new Set(rows.map((r) => r.name));
  const unknownTracking = Object.keys(tracked)
    .filter((name) => !known.has(name))
    .sort(byName);
  return { entry: spec, ...(absent === undefined ? {} : { absent }), rows, unknownTracking };
}

export function counts(report: PackageReport): Readonly<Record<RowStatus, number>> {
  const result = { built: 0, missing: 0, extra: 0 };
  for (const r of report.rows) {
    result[r.status]++;
  }
  return result;
}

const cell = (text: string): string => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
const link = (text: string, target: string): string => `[${text}](${target})`;
const site = (file: string, line: number, fromDir: string): string =>
  link(
    `${path.basename(file)}:${String(line)}`,
    `${path.relative(fromDir, file)}#L${String(line)}`,
  );
const noPackage = (entry: SpecEntry): string =>
  entry.key.startsWith('adapter-') ? 'no package yet (recipe draft, DL-05)' : 'no package yet';
const target = (entry: SpecEntry): string =>
  entry.pkg === undefined ? noPackage(entry) : `\`${entry.pkg}\` \`${entry.subpath ?? '.'}\``;

const partNote = ({ partOf }: SpecEntry): string =>
  partOf === undefined
    ? ''
    : ` (part of ${link(partOf, `${partOf}.md`)}, which counts the names this spec does not list)`;

const issueLinks = (issues: readonly number[] = []): string =>
  issues.map((n) => link(`#${String(n)}`, `${ISSUES_URL}/${String(n)}`)).join(', ');

function decisionLinks(decisions: readonly Decision[] = []): string {
  return decisions
    .map((d) => {
      const where = [
        d.offset === undefined ? '' : `offset ${String(d.offset)}`,
        d.line === undefined ? '' : `line ${String(d.line)}`,
      ].filter(Boolean);
      return link(d.id, d.url) + (where.length === 0 ? '' : ` (${where.join(', ')})`);
    })
    .join(', ');
}

function kindNote(r: Row): string {
  return r.spec !== undefined && r.main !== undefined && kindText(r.spec) !== kindText(r.main)
    ? `kind differs: spec ${kindText(r.spec)}, main ${kindText(r.main)}`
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
  const labels = new Set(found.map((r) => r.label));
  const mapped = migration.upgrade
    .filter((u) => u.target === pkg && u.introduces.includes(name) && !labels.has(u.key))
    .map((u): EffectRef => ({
      label: u.key,
      page: `${OUT_DIR}/upgrade.md`,
      disposition: u.outcome,
      primary: true,
    }));
  return [...found, ...mapped];
}

/** The column "From Effect": the Effect exports that become this export, then a count of those that only use it. */
function replacesOf(refs: readonly EffectRef[], fromDir: string, root: string): string {
  const primary = refs.filter((r) => r.primary);
  const uses = refs.length - primary.length;
  const shown = primary.slice(0, REPLACES_SHOWN).map((r) => refLink(r, fromDir, root));
  const more =
    primary.length > REPLACES_SHOWN ? [`${String(primary.length - REPLACES_SHOWN)} more`] : [];
  const used = uses === 0 ? [] : [`used in ${String(uses)} more`];
  return [...shown, ...more, ...used].join(', ');
}

function renderRow(r: Row, report: PackageReport, root: string, migration: Migration): string {
  const fromDir = path.join(root, OUT_DIR);
  const specCell =
    r.spec === undefined
      ? ''
      : site(path.join(root, SPECS_DIR, report.entry.spec), r.spec.line, fromDir);
  const mainCell =
    r.main === undefined
      ? 'no'
      : `${kindText(r.main)} ${site(path.join(root, r.main.file), r.main.line, fromDir)}`;
  const notes = [kindNote(r), r.tracking.notes ?? ''].filter(Boolean).join('; ');
  const shown = r.spec ?? r.main;
  const cells = [
    r.name,
    shown === undefined ? '' : kindText(shown),
    specCell,
    mainCell,
    ...(hasFromEffect(migration)
      ? [replacesOf(refsOf(r.name, report.entry.pkg, migration), fromDir, root)]
      : []),
    issueLinks(r.tracking.issues),
    decisionLinks(r.tracking.decisions),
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

function groupOf(r: Row): ExportKind {
  const kinds = (r.spec ?? r.main)?.kinds ?? [];
  return KIND_GROUPS.find(([kind]) => kinds.includes(kind))?.[0] ?? 'other';
}

const statusCounts = (rows: readonly Row[]): string => {
  const c = { built: 0, missing: 0, extra: 0 };
  for (const r of rows) {
    c[r.status]++;
  }
  return `built ${String(c.built)}, missing ${String(c.missing)}, extra ${String(c.extra)}`;
};

const outcomeCounts = (rows: readonly UpgradeRow[]): string =>
  ['exact', 'inferred', 'defaulted', 'fallback']
    .map((o) => `${o} ${String(rows.filter((u) => u.outcome === o).length)}`)
    .join(', ');

/** The upgrade table: one row per Effect API, with what it becomes and how sure the rewrite is. */
function upgradeTable(rows: readonly UpgradeRow[]): string[] {
  return [
    '| Effect API | Becomes | Introduces | Outcome | Confidence | Fix | Group | Guide | Deviations | Decisions |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((u) =>
      [
        `\`${u.key}\``,
        u.replacement,
        u.introduces.map((n) => `\`${n}\``).join(', '),
        u.outcome,
        u.confidence,
        u.fix,
        u.group,
        link(u.anchor, `${GUIDE_PATH}#${u.anchor}`),
        u.deviations.join(', '),
        u.decisions.join(', '),
      ]
        .map(cell)
        .reduce((line, text) => `${line} ${text} |`, '|'),
    ),
  ];
}

const byKey = (a: UpgradeRow, b: UpgradeRow): number => byName(a.key, b.key);

interface KindGroup {
  readonly title: string;
  readonly rows: readonly Row[];
}

function kindGroups(report: PackageReport): readonly KindGroup[] {
  return KIND_GROUPS.map(([kind, title]) => ({
    title,
    rows: report.rows.filter((r) => groupOf(r) === kind),
  })).filter((g) => g.rows.length > 0);
}

function kindSummary(report: PackageReport, groups: readonly KindGroup[]): string[] {
  return groups.length === 0
    ? []
    : [
        '',
        '| Kind | Exports | Built | Missing | Extra |',
        '| --- | --- | --- | --- | --- |',
        ...groups.map((g) => {
          const k = counts({ ...report, rows: g.rows });
          return `| ${link(g.title, `#${g.title.toLowerCase()}`)} | ${String(g.rows.length)} | ${String(k.built)} | ${String(k.missing)} | ${String(k.extra)} |`;
        }),
      ];
}

function kindTable(
  g: KindGroup,
  report: PackageReport,
  root: string,
  migration: Migration,
): string[] {
  const withReplaces = hasFromEffect(migration);
  return [
    '',
    `## ${g.title}`,
    '',
    `${String(g.rows.length)} exports: ${statusCounts(g.rows)}.`,
    '',
    `| Export | Kind | Spec | On main |${withReplaces ? ' From Effect |' : ''} Issues | Decisions | Notes |`,
    `| --- | --- | --- | --- |${withReplaces ? ' --- |' : ''} --- | --- | --- |`,
    ...g.rows.map((r) => renderRow(r, report, root, migration)),
  ];
}

/** Every Effect export that leads to an export of this page, in full (the column shows the first few). */
function fromEffectSection(report: PackageReport, root: string, migration: Migration): string[] {
  const fromDir = path.join(root, OUT_DIR);
  const rows = report.rows
    .map((r) => ({ name: r.name, refs: refsOf(r.name, report.entry.pkg, migration) }))
    .filter((r) => r.refs.length > 0);
  if (rows.length === 0) {
    return [];
  }
  const join = (refs: readonly EffectRef[], limit: number): string => {
    const shown = refs.slice(0, limit).map((r) => refLink(r, fromDir, root));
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
    ...rows.map((r) =>
      [
        r.name,
        join(
          r.refs.filter((x) => x.primary),
          100,
        ),
        join(
          r.refs.filter((x) => !x.primary),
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
    : migration.upgrade.filter((u) => u.target === pkg).sort(byKey);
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
  const c = counts(report);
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
    `Built ${String(c.built)}, missing ${String(c.missing)}, extra ${String(c.extra)}.`,
    ...kindSummary(report, groups),
    ...(upgrade.length === 0
      ? []
      : [
          '',
          `Upgrade from Effect: ${String(upgrade.length)} APIs, see ${link('Upgrade from Effect', '#upgrade-from-effect')}.`,
        ]),
    ...groups.flatMap((g) => kindTable(g, report, root, migration)),
    ...fromEffectSection(report, root, migration),
    ...upgradeSection(upgrade),
    ...(report.unknownTracking.length === 0
      ? []
      : [
          '',
          `Tracking entries without an export: ${report.unknownTracking.map((n) => `\`${n}\``).join(', ')}`,
        ]),
  ];
  return `${lines.join('\n')}\n`;
}

/** Names a mapping row says the upgrade introduces into a package, that no page of that package lists. */
export function unlistedIntroduces(
  reports: readonly PackageReport[],
  upgrade: readonly UpgradeRow[],
): readonly string[] {
  const listed = new Set(
    reports.flatMap((r) => r.rows.map((row) => `${r.entry.pkg ?? ''}\u0000${row.name}`)),
  );
  return [
    ...new Set(
      upgrade
        .filter((u) => u.target.startsWith('@'))
        .flatMap((u) => u.introduces.map((n) => ({ target: u.target, name: n })))
        .filter((x) => !listed.has(`${x.target}\u0000${x.name}`))
        .map((x) => `${x.target}: ${x.name}`),
    ),
  ].sort(byName);
}

function migrationSection(migration: Migration, unlisted: readonly string[]): string[] {
  const upgrade = migration.upgrade;
  const adopt = migration.adopt.rules;
  const issues = ADOPT_ISSUES.map((n) => link(`#${String(n)}`, `${ISSUES_URL}/${String(n)}`)).join(
    ', ',
  );
  const rules = adopt.length === 0 ? '' : `: ${adopt.map((r) => `\`${r}\``).join(', ')}`;
  return [
    '## Migration paths',
    '',
    '- Upgrade (Effect 3 or 4 to better-effect): `better-effect upgrade`, then `better-effect check`. Each package page has a column "From Effect" (the Effect exports whose replacement text starts with the export, read from the conversion bundles, plus the names a mapping row introduces), a section "From Effect" with every such export and those that only use it, and a section "Upgrade from Effect" with every Effect API that targets the package. The links go to the pages of [docs/migration/exports](../migration/exports/README.md); the links come from reading the replacement texts, so check a few rows; the whole table is in [upgrade.md](upgrade.md). Guide: [effect-to-better-effect.md](../migration/effect-to-better-effect.md).',
    upgrade.length === 0
      ? '  No mapping data was loaded.'
      : `  ${String(upgrade.length)} Effect APIs: ${outcomeCounts(upgrade)}.`,
    `- Adopt (plain JavaScript or TypeScript to better-effect): the \`adopt\` lint preset and the \`better-effect adopt\` command, tracked in ${issues} (DL-120). The preset has ${String(adopt.length)} built rules${rules}. The ledger column "plain-TS pattern this replaces" does not exist yet, so no export is linked to a plain-TS pattern; when the column lands, add an "Adopts" column to the kind tables.`,
    ...(unlisted.length === 0
      ? []
      : [
          `- Names the upgrade writes into a better-effect package that no page lists (the mapping and the spec disagree, or the name is a member of the op context, not an import): ${unlisted.map((n) => `\`${n}\``).join(', ')}.`,
        ]),
    '',
  ];
}

/** `upgrade.md`: every Effect API of the mapping table, one table per target (a package, or platform for native code). */
export function renderUpgrade(upgrade: readonly UpgradeRow[]): string {
  const targets = [...new Set(upgrade.map((u) => u.target))].sort(byName);
  return [
    '# Upgrade from Effect 3 and 4',
    '',
    'Generated by `tools/scripts/api-map.ts`; do not edit. What `better-effect upgrade` writes for each Effect API, from the mapping table of `@better-effect/lint` (`packages/lint/src/mapping.ts`).',
    `Guide: ${link('effect-to-better-effect.md', GUIDE_PATH)}. The mapping table does not tell Effect 3 from Effect 4: one row covers the API in both; where they differ the deviations column points at the rule (DV-02, the flat cause of v4).`,
    '',
    `${String(upgrade.length)} Effect APIs: ${outcomeCounts(upgrade)}. A target that is a package is a better-effect package; "platform" is native JavaScript (no package added).`,
    '',
    '| Target | APIs | Exact | Inferred | Defaulted | Fallback |',
    '| --- | --- | --- | --- | --- | --- |',
    ...targets.map((t) => {
      const rows = upgrade.filter((u) => u.target === t);
      const n = (o: string): string => String(rows.filter((u) => u.outcome === o).length);
      return `| ${link(t, `#${t.replaceAll(/[^a-z0-9 -]/g, '').replaceAll(' ', '-')}`)} | ${String(rows.length)} | ${n('exact')} | ${n('inferred')} | ${n('defaulted')} | ${n('fallback')} |`;
    }),
    ...targets.flatMap((t) => [
      '',
      `## ${t}`,
      '',
      ...upgradeTable(upgrade.filter((u) => u.target === t).sort(byKey)),
    ]),
    '',
  ].join('\n');
}

/** The State cell of a README row. */
function stateOf({ entry, absent }: PackageReport): string {
  if (entry.pkg === undefined) return noPackage(entry);
  return entry.partOf === undefined ? (absent ?? 'compared') : `part of ${entry.partOf}`;
}

export function renderIndex(
  reports: readonly PackageReport[],
  packagesWithoutSpec: readonly string[],
  unknownTracking: readonly string[],
  migration: Migration = NO_MIGRATION,
): string {
  const total = { built: 0, missing: 0, extra: 0 };
  const rows = reports.map((report) => {
    const c = counts(report);
    // The names of a part are counted by the spec that covers the whole entry.
    if (report.entry.partOf === undefined) {
      total.built += c.built;
      total.missing += c.missing;
      total.extra += c.extra;
    }
    return `| ${link(report.entry.key, `${report.entry.key}.md`)} | ${report.entry.pkg === undefined ? '' : target(report.entry)} | ${cell(stateOf(report))} | ${String(c.built)} | ${String(c.missing)} | ${String(c.extra)} |`;
  });
  const orphans = [
    ...reports.flatMap((r) => r.unknownTracking.map((name) => `${r.entry.key}: ${name}`)),
    ...unknownTracking,
  ];
  return [
    '# API map',
    '',
    'Generated by `tools/scripts/api-map.ts`; do not edit. Drive is the master of decisions; the spec is its mirror in `docs/architecture/specs/api-sources`.',
    'Regenerate: `pnpm nx run tools:api-map`. Issues and decisions come from `tracking.json` in this folder.',
    '',
    'Each package page has one table per kind (functions, classes, constants, enums, namespaces, interfaces, types), preceded by a count per kind. Columns: Export, Kind (function, const, class, interface, type, namespace), Spec (link to the .d.ts line), On main (kind and declaration link), Issues, Decisions (Drive link with offset and line), Notes.',
    '',
    '- built: the same name is in the TypeScript export list of main (not a grep). A kind difference (spec type, main const) is noted in Notes.',
    '- missing: in the spec, not on main (all exports of a spec without a package or entry).',
    '- extra: on main, not in the spec: needs a decision or a spec update.',
    '- part of: the spec lists some names of an entry that another spec covers. Its page lists no extras and the total leaves its row out, because the other spec counts those names.',
    '',
    '| Spec | Package entry | State | Built | Missing | Extra |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    `| **total** | | | ${String(total.built)} | ${String(total.missing)} | ${String(total.extra)} |`,
    '',
    `Packages on main without a spec file: ${packagesWithoutSpec.length === 0 ? 'none' : packagesWithoutSpec.map((n) => `\`${n}\``).join(', ')}.`,
    '',
    ...migrationSection(migration, unlistedIntroduces(reports, migration.upgrade)),
    '## tracking entries without an export',
    '',
    ...(orphans.length === 0 ? ['none'] : orphans.map((o) => `- ${o}`)),
    '',
  ].join('\n');
}

/** Spec entries of the folder: the map plus the adapter-* recipe drafts (DL-05); any other unmapped file is an error. */
export function discoverEntries(
  specFiles: readonly string[],
  map: readonly SpecEntry[] = SPEC_MAP,
): readonly SpecEntry[] {
  const mapped = new Set(map.map((e) => e.spec));
  const found = specFiles
    .filter((f) => f.endsWith('.d.ts') && !mapped.has(f))
    .map((f): SpecEntry => {
      if (!f.startsWith('adapter-')) {
        throw new Error(`unmapped spec file ${f}: add it to SPEC_MAP`);
      }
      return { key: f.slice(0, -'.d.ts'.length), spec: f };
    });
  return [...map, ...found].sort((a, b) => byName(a.key, b.key));
}

const countOf = (entries: readonly SpecEntry[], key: string): number =>
  entries.filter((e) => e.key === key).length;

const samePackageEntry = (part: SpecEntry, whole: SpecEntry): boolean =>
  part.pkg !== undefined &&
  part.pkg === whole.pkg &&
  (part.subpath ?? '.') === (whole.subpath ?? '.');

/** Why `part` cannot be a part of the spec it names; undefined for a sound relation or no relation. */
function relationError(part: SpecEntry, entries: readonly SpecEntry[]): string | undefined {
  const { key, partOf } = part;
  if (partOf === undefined) return undefined;
  if (partOf === key) {
    return `spec "${key}" is part of itself; set partOf to the key of the spec that covers the whole entry`;
  }
  const subject = `spec "${key}" is part of "${partOf}"`;
  const own = countOf(entries, key);
  if (own > 1) {
    return `${subject}, but ${String(own)} spec entries share the key "${key}"; give every entry its own key`;
  }
  const shared = countOf(entries, partOf);
  if (shared > 1) {
    return `${subject}, a key that ${String(shared)} spec entries share; give every entry its own key`;
  }
  const whole = entries.find((e) => e.key === partOf);
  if (whole === undefined || !samePackageEntry(part, whole)) {
    return `${subject}, which is not a spec entry of the same package entry`;
  }
  return whole.partOf === undefined
    ? undefined
    : `${subject}, which is itself part of "${whole.partOf}"; set partOf to "${whole.partOf}"`;
}

/** Rejects the first broken part relation, in the order of the entries. */
function checkParts(entries: readonly SpecEntry[]): void {
  const error = entries.map((e) => relationError(e, entries)).find((found) => found !== undefined);
  if (error !== undefined) throw new Error(error);
}

/** Rejects a part that lists a name its whole does not: no page would count that name. */
function checkPartNames(
  entries: readonly SpecEntry[],
  exportsOf: (entry: SpecEntry) => readonly ExportInfo[],
): void {
  for (const part of entries) {
    const whole = entries.find((e) => e.key === part.partOf);
    if (whole === undefined) continue;
    const listed = new Set(exportsOf(whole).map((info) => info.name));
    const unlisted = exportsOf(part).find((info) => !listed.has(info.name));
    if (unlisted !== undefined) {
      throw new Error(
        `spec "${part.key}" lists ${unlisted.name}, which spec "${whole.key}" does not list; add it to ${whole.spec} or remove partOf`,
      );
    }
  }
}

function readPackages(root: string): ReadonlyMap<string, string> {
  const dir = path.join(root, 'packages');
  const result = new Map<string, string>();
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    const manifest = path.join(dir, name, 'package.json');
    if (existsSync(manifest)) {
      const data: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
      if (isRecord(data) && typeof data['name'] === 'string') {
        result.set(data['name'], path.join(dir, name));
      }
    }
  }
  return result;
}

/** Export names of each better-effect package: spec and main of every page of the package. */
function exportListsOf(
  reports: readonly PackageReport[],
): ReadonlyMap<string, ReadonlySet<string>> {
  const lists = new Map<string, Set<string>>();
  for (const report of reports) {
    const names = lists.get(report.entry.pkg ?? '') ?? new Set<string>();
    report.rows.forEach((r) => names.add(r.name));
    lists.set(report.entry.pkg ?? '', names);
  }
  return lists;
}

/** All generated files, name to content: README.md plus one file per spec. */
export function generate(
  root: string,
  map: readonly SpecEntry[] = SPEC_MAP,
  migration: Migration = NO_MIGRATION,
): ReadonlyMap<string, string> {
  const specsDir = path.join(root, SPECS_DIR);
  if (!existsSync(specsDir)) {
    throw new Error(`${SPECS_DIR} not found`);
  }
  const trackingFile = path.join(root, OUT_DIR, 'tracking.json');
  const tracking = existsSync(trackingFile)
    ? parseTracking(readFileSync(trackingFile, 'utf8'))
    : {};
  const entries = discoverEntries(readdirSync(specsDir), map);
  checkParts(entries);
  const missingSpec = entries.find((e) => !existsSync(path.join(specsDir, e.spec)));
  if (missingSpec !== undefined) {
    throw new Error(`${SPECS_DIR}/${missingSpec.spec} not found`);
  }
  const packages = readPackages(root);
  const mains = entries.map((e): ReturnType<typeof resolveMainEntry> => {
    const dir = e.pkg === undefined ? undefined : packages.get(e.pkg);
    if (e.pkg !== undefined && dir === undefined) {
      return { absent: `package ${e.pkg} not found in packages/` };
    }
    return dir === undefined ? {} : resolveMainEntry(dir, e.subpath ?? '.');
  });
  const exported = listExports(
    [
      ...entries.map((e) => path.join(specsDir, e.spec)),
      ...mains.flatMap((m) => (m.file === undefined ? [] : [m.file])),
    ],
    root,
  );
  const specExportsOf = (e: SpecEntry): readonly ExportInfo[] =>
    exported.get(path.join(specsDir, e.spec)) ?? [];
  checkPartNames(entries, specExportsOf);
  const reports = entries.map((e, index) => {
    const main = mains[index];
    const file = main?.file;
    const absent = main?.absent;
    return buildReport(
      e,
      specExportsOf(e),
      file === undefined ? undefined : exported.get(file),
      tracking,
      absent,
    );
  });
  const linked: Migration = {
    ...migration,
    links: buildLinks(migration.docs, exportListsOf(reports)),
  };
  const keys = new Set(entries.map((e) => e.key));
  const specced = new Set(entries.flatMap((e) => (e.pkg === undefined ? [] : [e.pkg])));
  const out = new Map<string, string>(
    reports.map((report) => [`${report.entry.key}.md`, renderPackage(report, root, linked)]),
  );
  out.set(
    'README.md',
    renderIndex(
      reports,
      [...packages.keys()].filter((name) => !specced.has(name)).sort(byName),
      Object.keys(tracking)
        .filter((key) => !keys.has(key))
        .sort(byName)
        .map((key) => `${key}: no such spec key`),
      linked,
    ),
  );
  if (migration.upgrade.length > 0) {
    out.set('upgrade.md', renderUpgrade(migration.upgrade));
  }
  return out;
}

const strings = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? (value as readonly unknown[]).filter((v): v is string => typeof v === 'string')
    : [];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

async function loadArray(file: string, name: string): Promise<readonly unknown[]> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  const value = isRecord(loaded) ? loaded[name] : undefined;
  if (!Array.isArray(value)) {
    throw new Error(`${file} does not export an array "${name}"`);
  }
  return value as readonly unknown[];
}

/** Reads the mapping table and the catalogue of the lint package; nothing is read when the files are absent (a fixture workspace). */
export async function loadMigration(root: string): Promise<Migration> {
  const mapping = path.join(root, MAPPING_SOURCE);
  const catalogue = path.join(root, CATALOGUE_SOURCE);
  const upgrade = existsSync(mapping)
    ? (await loadArray(mapping, 'MAPPING')).flatMap((entry): UpgradeRow[] =>
        isRecord(entry)
          ? [
              {
                key: text(entry['key']),
                target: text(entry['target']),
                replacement: text(entry['replacement']),
                introduces: strings(entry['introduces']),
                outcome: text(entry['outcome']),
                confidence: text(entry['confidence']),
                fix: text(entry['fix']),
                group: text(entry['group']),
                anchor: text(entry['anchor']),
                deviations: strings(entry['deviations']),
                decisions: strings(entry['decisions']),
              },
            ]
          : [],
      )
    : [];
  const rules = existsSync(catalogue)
    ? (await loadArray(catalogue, 'CATALOGUE')).flatMap((row) =>
        isRecord(row) &&
        row['status'] === 'built' &&
        strings(row['presets']).includes('adopt') &&
        typeof row['id'] === 'string'
          ? [row['id']]
          : [],
      )
    : [];
  const bundlesDir = path.join(root, BUNDLES_DIR);
  const docs = existsSync(bundlesDir)
    ? [...readBundles(root)].flatMap(([name, text]) => parseBundle(name, text))
    : [];
  return { upgrade, adopt: { rules: rules.sort(byName) }, docs, links: new Map() };
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const rootArg = args.indexOf('--root');
  const root = rootArg === -1 ? cwd : path.resolve(cwd, args[rootArg + 1] ?? '');
  try {
    const out = generate(root, SPEC_MAP, await loadMigration(root));
    mkdirSync(path.join(root, OUT_DIR), { recursive: true });
    for (const [name, content] of out) {
      writeFileSync(path.join(root, OUT_DIR, name), content);
    }
    console.log(`api-map: wrote ${String(out.size)} files to ${OUT_DIR}`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
