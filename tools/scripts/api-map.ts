import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import ts from 'typescript';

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

export const SPECS_DIR = 'docs/architecture/specs/api-sources';
export const OUT_DIR = 'docs/api-map';
export const ISSUES_URL = 'https://github.com/better-effect/effect/issues';

const entry = (key: string, pkg: string, subpath = '.'): SpecEntry => ({
  key,
  spec: `${key}.d.ts`,
  pkg,
  subpath,
});
/**
 * Read from each package.json "exports": on main only the "." entry of core exists, so core/shim and
 * core/types resolve to "no entry". codemod, config, stream, sync and otel have no package at all.
 */
export const SPEC_MAP: readonly SpecEntry[] = [
  entry('core', '@better-effect/core'),
  entry('core-shim', '@better-effect/core', './shim'),
  entry('core-types', '@better-effect/core', './types'),
  ...['schedule', 'cache', 'wire', 'test', 'schema', 'lint'].map((name) =>
    entry(name, `@better-effect/${name}`),
  ),
  ...['codemod', 'config', 'stream', 'sync', 'otel'].map((key) => ({ key, spec: `${key}.d.ts` })),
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
    ...(mainExports ?? [])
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

function renderRow(r: Row, report: PackageReport, root: string): string {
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

export function renderPackage(report: PackageReport, root: string): string {
  const c = counts(report);
  const groups = KIND_GROUPS.map(([kind, title]) => ({
    title,
    rows: report.rows.filter((r) => groupOf(r) === kind),
  })).filter((g) => g.rows.length > 0);
  const lines = [
    `# ${report.entry.key}`,
    '',
    'Generated by `tools/scripts/api-map.ts`; do not edit. Drive is the master of decisions.',
    '',
    `Spec: ${link(report.entry.spec, `../architecture/specs/api-sources/${report.entry.spec}`)}. Main: ${target(report.entry)}${
      report.absent === undefined ? '' : ` (${report.absent})`
    }.`,
    `Built ${String(c.built)}, missing ${String(c.missing)}, extra ${String(c.extra)}.`,
  ];
  if (groups.length > 0) {
    lines.push(
      '',
      '| Kind | Exports | Built | Missing | Extra |',
      '| --- | --- | --- | --- | --- |',
      ...groups.map((g) => {
        const k = counts({ ...report, rows: g.rows });
        return `| ${link(g.title, `#${g.title.toLowerCase()}`)} | ${String(g.rows.length)} | ${String(k.built)} | ${String(k.missing)} | ${String(k.extra)} |`;
      }),
    );
  }
  for (const g of groups) {
    lines.push(
      '',
      `## ${g.title}`,
      '',
      `${String(g.rows.length)} exports: ${statusCounts(g.rows)}.`,
      '',
      '| Export | Kind | Spec | On main | Issues | Decisions | Notes |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...g.rows.map((r) => renderRow(r, report, root)),
    );
  }
  if (report.unknownTracking.length > 0) {
    lines.push(
      '',
      `Tracking entries without an export: ${report.unknownTracking.map((n) => `\`${n}\``).join(', ')}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

export function renderIndex(
  reports: readonly PackageReport[],
  packagesWithoutSpec: readonly string[],
  unknownTracking: readonly string[],
): string {
  const total = { built: 0, missing: 0, extra: 0 };
  const rows = reports.map((report) => {
    const c = counts(report);
    total.built += c.built;
    total.missing += c.missing;
    total.extra += c.extra;
    const state =
      report.entry.pkg === undefined ? noPackage(report.entry) : (report.absent ?? 'compared');
    return `| ${link(report.entry.key, `${report.entry.key}.md`)} | ${report.entry.pkg === undefined ? '' : target(report.entry)} | ${cell(state)} | ${String(c.built)} | ${String(c.missing)} | ${String(c.extra)} |`;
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
    '',
    '| Spec | Package entry | State | Built | Missing | Extra |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    `| **total** | | | ${String(total.built)} | ${String(total.missing)} | ${String(total.extra)} |`,
    '',
    `Packages on main without a spec file: ${packagesWithoutSpec.length === 0 ? 'none' : packagesWithoutSpec.map((n) => `\`${n}\``).join(', ')}.`,
    '',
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

/** All generated files, name to content: README.md plus one file per spec. */
export function generate(
  root: string,
  map: readonly SpecEntry[] = SPEC_MAP,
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
  const reports = entries.map((e, index) => {
    const main = mains[index];
    const file = main?.file;
    const absent = main?.absent;
    return buildReport(
      e,
      exported.get(path.join(specsDir, e.spec)) ?? [],
      file === undefined ? undefined : exported.get(file),
      tracking,
      absent,
    );
  });
  const keys = new Set(entries.map((e) => e.key));
  const specced = new Set(entries.flatMap((e) => (e.pkg === undefined ? [] : [e.pkg])));
  const out = new Map<string, string>(
    reports.map((report) => [`${report.entry.key}.md`, renderPackage(report, root)]),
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
    ),
  );
  return out;
}

export function main(args: readonly string[], cwd: string): number {
  const rootArg = args.indexOf('--root');
  const root = rootArg === -1 ? cwd : path.resolve(cwd, args[rootArg + 1] ?? '');
  try {
    const out = generate(root);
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
  process.exitCode = main(argv.slice(2), process.cwd());
}
