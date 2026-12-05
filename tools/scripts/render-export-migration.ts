import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import { err, ok, op, run, unreachable } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import { ExportMigrationError } from './export-migration-error.ts';

export const BUNDLES_DIR = 'docs/conversion';
export const OUT_DIR = 'docs/migration/exports';
export const GUIDE_FILE = 'docs/migration/effect-to-better-effect.md';
export const MAPPING_SOURCE = 'packages/lint/src/mapping.ts';
const EXIT_OK = 0;
const EXIT_DRIFT = 1;
const EXIT_ERROR = 2;

export type Disposition =
  | 'core'
  | 'package'
  | 'new-in-be'
  | 'platform'
  | 'standard'
  | 'not-needed'
  | 'out-of-scope'
  | 'tooling'
  | 'open';

export interface ExportRow {
  readonly name: string;
  readonly kinds: readonly string[];
  readonly disposition: string;
  readonly instead: string;
  readonly note: string;
}

export interface ModuleDoc {
  readonly id: string;
  readonly bundle: string;
  readonly declared: number;
  readonly listed: number;
  readonly purpose: string;
  readonly moduleDisposition: string;
  readonly rows: readonly ExportRow[];
  readonly rest: string;
}

export interface Group {
  readonly title: string;
  readonly lead: string;
  readonly dispositions: readonly string[];
}

export const GROUPS: readonly Group[] = [
  {
    title: 'Becomes a better-effect API',
    lead: 'Write this from a better-effect package instead.',
    dispositions: ['core', 'package', 'new-in-be'],
  },
  {
    title: 'Becomes plain JavaScript or a standard API',
    lead: 'No better-effect import: the language, the runtime or a standard such as OpenTelemetry does it.',
    dispositions: ['platform', 'standard'],
  },
  {
    title: 'Removed: nothing to write',
    lead: 'No counterpart. The name goes away; the column "Use instead" says what the code does without it.',
    dispositions: ['not-needed'],
  },
  {
    title: 'Out of scope: use a library',
    lead: 'better-effect does not ship it; the column "Use instead" names the library or pattern.',
    dispositions: ['out-of-scope'],
  },
  {
    title: 'Open or tooling',
    lead: 'Not decided yet, or handled by tooling.',
    dispositions: ['open', 'tooling'],
  },
];

const SYNC_NOTE = '> Synced from Google Drive';

const failure = (message: string): Err<ExportMigrationError> =>
  err(new ExportMigrationError({ message }));

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function splitRow(line: string): readonly string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

const unquote = (cell: string): string => cell.replace(/^`+/, '').replace(/`+$/, '');

function mergeRows(rows: readonly ExportRow[]): readonly ExportRow[] {
  const merged = new Map<string, ExportRow>();
  for (const row of rows) {
    const key = `${row.name}\u0000${row.disposition}\u0000${row.instead}\u0000${row.note}`;
    const found = merged.get(key);
    merged.set(
      key,
      found === undefined
        ? row
        : { ...found, kinds: [...new Set([...found.kinds, ...row.kinds])].sort(byText) },
    );
  }
  return [...merged.values()];
}

function parseRow(
  bundle: string,
  id: string,
  line: string,
): Result<ExportRow | undefined, ExportMigrationError> {
  if (!line.startsWith('|') || /^\|\s*-/.test(line) || /^\|\s*Export\s*\|/.test(line)) {
    return ok(undefined);
  }
  const cells = splitRow(line);
  if (cells.length < 5) {
    return failure(`${bundle}: module ${id}: row has ${String(cells.length)} cells: ${line}`);
  }
  return ok({
    name: unquote(cells[0] ?? ''),
    kinds: [cells[1] ?? ''],
    disposition: unquote(cells[2] ?? ''),
    instead: cells[3] ?? '',
    note: cells.slice(4).join(' | '),
  });
}

function parseRows(
  bundle: string,
  id: string,
  lines: readonly string[],
): Result<readonly ExportRow[], ExportMigrationError> {
  const rows: ExportRow[] = [];
  for (const line of lines) {
    const parsed = parseRow(bundle, id, line);
    if (parsed.kind !== 'ok') return parsed;
    if (parsed.value !== undefined) rows.push(parsed.value);
  }
  return ok(rows);
}

function parseModule(
  id: string,
  bundle: string,
  body: string,
): Result<ModuleDoc, ExportMigrationError> {
  const lines = body.split('\n');
  const field = (prefix: string): string =>
    (lines.find((l) => l.startsWith(prefix)) ?? '').slice(prefix.length).trim();
  const start = lines.findIndex((l) => l.startsWith('## Exports'));
  if (start === -1) {
    return failure(`${bundle}: module ${id} has no "## Exports" section`);
  }
  const after = lines.slice(start + 1);
  const length = after.findIndex((l) => l.startsWith('## '));
  const tableLines = length === -1 ? after : after.slice(0, length);
  const parsed = parseRows(bundle, id, tableLines);
  if (parsed.kind !== 'ok') return parsed;
  const rows = parsed.value;
  const declared = /\((\d+)\)/.exec(lines[start] ?? '')?.[1];
  return ok({
    id,
    declared: declared === undefined ? rows.length : Number(declared),
    listed: rows.length,
    bundle,
    purpose: field('Upstream purpose:'),
    moduleDisposition: field('Module disposition:'),
    rows: mergeRows(rows),
    rest: (length === -1 ? [] : after.slice(length))
      .filter((l) => !l.startsWith(SYNC_NOTE))
      .join('\n')
      .replace(/\n---\s*$/, '')
      .trim(),
  });
}

export function parseBundle(
  bundle: string,
  text: string,
): Result<readonly ModuleDoc[], ExportMigrationError> {
  const parts = text.split(/^<!-- file: (.+?) -->$/m);
  const docs: ModuleDoc[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const file = parts[i] ?? '';
    const match = /^api\/packages\/(.+)\.md$/.exec(file);
    if (match?.[1] === undefined) continue;
    const doc = parseModule(match[1], bundle, parts[i + 1] ?? '');
    if (doc.kind !== 'ok') return doc;
    docs.push(doc.value);
  }
  return ok(docs);
}

export interface GuideLink {
  readonly key: string;
  readonly anchor: string;
  readonly outcome: string;
  readonly confidence: string;
}

const PLACEHOLDER_ANCHOR = 'not-yet-covered';

const RE_IDS = /\b(?:DL|DV|SP|CC|RT|QG|QS|D|Q|N)-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b/g;

export function idsIn(text: string): readonly string[] {
  return [...new Set(text.match(RE_IDS) ?? [])];
}

const cell = (text: string): string => text.replaceAll('\n', ' ');
const row = (cells: readonly string[]): string => `| ${cells.map(cell).join(' | ')} |`;

const packageOf = (id: string): string => id.split('/')[0] ?? id;
const moduleOf = (id: string): string => id.split('/').slice(1).join('/') || id;
const stem = (id: string): string => path.posix.basename(id);
const qualified = (doc: ModuleDoc, name: string): string => `${stem(doc.id)}.${name}`;

const count = (rows: readonly ExportRow[], dispositions: readonly string[]): number =>
  rows.filter((r) => dispositions.includes(r.disposition)).length;

function guideCell(doc: ModuleDoc, name: string, guide: ReadonlyMap<string, GuideLink>): string {
  const found = packageOf(doc.id) === 'effect' ? guide.get(qualified(doc, name)) : undefined;
  if (found === undefined || found.anchor === PLACEHOLDER_ANCHOR) return '';
  const toGuide = path.posix.relative(path.posix.dirname(`${OUT_DIR}/${doc.id}.md`), GUIDE_FILE);
  return `[${found.anchor}](${toGuide}#${found.anchor}) (${found.outcome}, ${found.confidence})`;
}

function groupTable(doc: ModuleDoc, group: Group, guide: ReadonlyMap<string, GuideLink>): string[] {
  const rows = doc.rows
    .filter((r) => group.dispositions.includes(r.disposition))
    .sort((a, b) => byText(a.name, b.name) || byText(a.instead, b.instead));
  if (rows.length === 0) return [];
  return [
    '',
    `## ${group.title}`,
    '',
    `${String(rows.length)} exports. ${group.lead}`,
    '',
    '| Effect export | Kind | Disposition | Use instead | Why | Decisions | Guide |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) =>
      row([
        `<a id="${r.name}"></a>\`${qualified(doc, r.name)}\``,
        r.kinds.join(', '),
        r.disposition,
        r.instead,
        r.note,
        idsIn(`${r.instead} ${r.note}`).join(', '),
        guideCell(doc, r.name, guide),
      ]),
    ),
  ];
}

export function renderModule(doc: ModuleDoc, guide: ReadonlyMap<string, GuideLink>): string {
  const toBundles = path.posix.relative(
    path.posix.dirname(`${OUT_DIR}/${doc.id}.md`),
    `${BUNDLES_DIR}/${doc.bundle}`,
  );
  const toIndex = path.posix.relative(path.posix.dirname(`${OUT_DIR}/${doc.id}.md`), OUT_DIR);
  const summary = GROUPS.map((g) => ({ g, n: count(doc.rows, g.dispositions) }))
    .filter((x) => x.n > 0)
    .map((x) => `${x.g.title.toLowerCase()} ${String(x.n)}`)
    .join('; ');
  return [
    `# ${packageOf(doc.id)}: ${stem(doc.id)} → better-effect`,
    '',
    `Generated by \`tools/scripts/render-export-migration.ts\` from [${doc.bundle}](${toBundles}); do not edit. Drive is the master of the decisions. [All modules](${toIndex}/README.md).`,
    '',
    `**What it is.** ${doc.purpose}`,
    '',
    `**What the module becomes.** ${doc.moduleDisposition}`,
    '',
    `${String(doc.rows.length)} exports: ${summary}.`,
    ...GROUPS.flatMap((g) => groupTable(doc, g, guide)),
    '',
    doc.rest,
    '',
  ].join('\n');
}

function countDifferences(docs: readonly ModuleDoc[]): string {
  const off = docs.filter((d) => d.declared !== d.listed).sort((a, b) => byText(a.id, b.id));
  return off.length === 0
    ? 'none'
    : [
        'The heading of these modules counts a different number of exports than their table has rows (the source counts a class and its namespace, or a value and a type, as separate exports). Every row of the table is on the page.',
        '',
        ...off.map(
          (d) =>
            `- [${d.id}](${d.id}.md): heading ${String(d.declared)}, table ${String(d.listed)}`,
        ),
      ].join('\n');
}

export function renderIndex(
  docs: readonly ModuleDoc[],
  threeOnly: readonly GuideLink[],
  recipes = 0,
): string {
  const packages = [...new Set(docs.map((d) => packageOf(d.id)))].sort(byText);
  const all = docs.flatMap((d) => d.rows);
  const counts = (rows: readonly ExportRow[]): string[] =>
    GROUPS.map((g) => String(count(rows, g.dispositions)));
  return [
    '# Every Effect export and what it becomes',
    '',
    'Generated by `tools/scripts/render-export-migration.ts` from the conversion bundles in `docs/conversion` (the master, DL-267); do not edit. Change a bundle, then regenerate.',
    'This is the per-name side of the upgrade: [effect-to-better-effect.md](../effect-to-better-effect.md) is the how-to, `better-effect upgrade` does the rewrite, and each page below says for every export of an Effect module what it becomes, with the reason and the decisions behind it. A name that was removed (for example `Effect.runSync`) is under "Removed: nothing to write" with what to use instead.',
    '',
    'The bundles describe the exports of the Effect 4 packages. Names that only Effect 3 had are listed at the end, from the upgrade mapping table.',
    '',
    `${String(all.length)} export rows in ${String(docs.length)} modules of ${String(packages.length)} packages. A row can stand for many exports where the source groups them (for example the 4,882 generated schemas of one provider); see "Count differences in the source".`,
    ...(recipes === 0
      ? []
      : [
          '',
          `${String(recipes)} more files in the bundles are cookbook recipes of the Effect AI docs (\`api/ai-docs\`), not modules; they feed the recipe pages of the docs site and have no export table.`,
        ]),
    '',
    '',
    'Columns: ' +
      GROUPS.map((g, i) => `(${String(i + 1)}) ${g.title.toLowerCase()}`).join('; ') +
      '.',
    '',
    '| Package | Modules | Exports | (1) | (2) | (3) | (4) | (5) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...packages.map((p) => {
      const mine = docs.filter((d) => packageOf(d.id) === p);
      const rows = mine.flatMap((d) => d.rows);
      return `| [${p}](#${p.replaceAll(/[^a-z0-9-]/g, '')}) | ${String(mine.length)} | ${String(rows.length)} | ${counts(rows).join(' | ')} |`;
    }),
    `| **total** | ${String(docs.length)} | ${String(all.length)} | ${counts(all).join(' | ')} |`,
    ...packages.flatMap((p) => [
      '',
      `## ${p}`,
      '',
      '| Module | Exports | (1) | (2) | (3) | (4) | (5) | What it becomes |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      ...docs
        .filter((d) => packageOf(d.id) === p)
        .sort((a, b) => byText(a.id, b.id))
        .map(
          (d) =>
            `| [${moduleOf(d.id)}](${d.id}.md) | ${String(d.rows.length)} | ${counts(d.rows).join(' | ')} | ${cell(d.moduleDisposition)} |`,
        ),
    ]),
    '',
    '## Count differences in the source',
    '',
    countDifferences(docs),
    '',
    '## Effect 3 names with no Effect 4 export',
    '',
    threeOnly.length === 0
      ? 'none'
      : [
          'These names are in the upgrade mapping table but in no module above, so they are Effect 3 names (or names the tool rewrites by pattern). The mapping row says what each becomes.',
          '',
          '| Effect API | Guide | Outcome | Confidence |',
          '| --- | --- | --- | --- |',
          ...threeOnly.map((g) =>
            row([
              `\`${g.key}\``,
              `[${g.anchor}](../effect-to-better-effect.md#${g.anchor})`,
              g.outcome,
              g.confidence,
            ]),
          ),
        ].join('\n'),
    '',
  ].join('\n');
}

export function threeOnlyOf(
  docs: readonly ModuleDoc[],
  guide: ReadonlyMap<string, GuideLink>,
): readonly GuideLink[] {
  const known = new Set(
    docs
      .filter((d) => packageOf(d.id) === 'effect')
      .flatMap((d) => d.rows.map((r) => qualified(d, r.name))),
  );
  const modules = new Set(docs.filter((d) => packageOf(d.id) === 'effect').map((d) => stem(d.id)));
  return [...guide.values()]
    .filter((g) => !known.has(g.key) && modules.has(g.key.split('.')[0] ?? ''))
    .sort((a, b) => byText(a.key, b.key));
}

function parseBundles(
  bundles: ReadonlyMap<string, string>,
): Result<readonly ModuleDoc[], ExportMigrationError> {
  const docs: ModuleDoc[] = [];
  for (const [name, text] of bundles) {
    const parsed = parseBundle(name, text);
    if (parsed.kind !== 'ok') return parsed;
    docs.push(...parsed.value);
  }
  const seen = new Set<string>();
  for (const doc of docs) {
    if (seen.has(doc.id)) return failure(`module ${doc.id} appears in two bundles`);
    seen.add(doc.id);
  }
  return ok(docs);
}

export function generate(
  bundles: ReadonlyMap<string, string>,
  guide: ReadonlyMap<string, GuideLink> = new Map(),
): Result<ReadonlyMap<string, string>, ExportMigrationError> {
  const parsed = parseBundles(bundles);
  if (parsed.kind !== 'ok') return parsed;
  const docs = parsed.value;
  const out = new Map<string, string>(docs.map((d) => [`${d.id}.md`, renderModule(d, guide)]));
  const recipes = [...bundles.values()].reduce(
    (sum, text) => sum + (text.match(/^<!-- file: api\/ai-docs\//gm) ?? []).length,
    0,
  );
  out.set('README.md', renderIndex(docs, threeOnlyOf(docs, guide), recipes));
  return ok(out);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export async function loadGuide(
  root: string,
): Promise<Result<ReadonlyMap<string, GuideLink>, ExportMigrationError>> {
  const file = path.join(root, MAPPING_SOURCE);
  if (!existsSync(file)) return ok(new Map());
  const loaded: unknown = await import(pathToFileURL(file).href);
  const table = isRecord(loaded) ? loaded['MAPPING'] : undefined;
  if (!Array.isArray(table)) {
    return failure(`${MAPPING_SOURCE} does not export an array "MAPPING"`);
  }
  const entries: GuideLink[] = [];
  for (const entry of table as readonly unknown[]) {
    if (isRecord(entry) && text(entry['anchor']) !== '' && text(entry['key']) !== '') {
      entries.push({
        key: text(entry['key']),
        anchor: text(entry['anchor']),
        outcome: text(entry['outcome']),
        confidence: text(entry['confidence']),
      });
    }
  }
  return ok(new Map(entries.map((e) => [e.key, e])));
}

export function readBundles(
  root: string,
): Result<ReadonlyMap<string, string>, ExportMigrationError> {
  const dir = path.join(root, BUNDLES_DIR);
  if (!existsSync(dir)) return failure(`${BUNDLES_DIR} not found`);
  const names = readdirSync(dir)
    .filter((n) => /^C\d\d-.*\.md$/.test(n))
    .sort(byText);
  return ok(new Map(names.map((n) => [n, readFileSync(path.join(dir, n), 'utf8')])));
}

function listFiles(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? listFiles(path.join(dir, e.name), `${prefix}${e.name}/`)
      : [`${prefix}${e.name}`],
  );
}

export function drift(root: string, out: ReadonlyMap<string, string>): readonly string[] {
  const dir = path.join(root, OUT_DIR);
  const findings: string[] = [];
  for (const [name, content] of out) {
    const file = path.join(dir, name);
    if (!existsSync(file)) findings.push(`missing ${name}`);
    else if (readFileSync(file, 'utf8') !== content) findings.push(`changed ${name}`);
  }
  for (const name of listFiles(dir)) {
    if (!out.has(name)) findings.push(`stale ${name}`);
  }
  return findings;
}

async function render(
  root: string,
): Promise<Result<ReadonlyMap<string, string>, ExportMigrationError>> {
  const bundles = readBundles(root);
  if (bundles.kind !== 'ok') return bundles;
  const guide = await loadGuide(root);
  if (guide.kind !== 'ok') return guide;
  return generate(bundles.value, guide.value);
}

function checkOutput(root: string, out: ReadonlyMap<string, string>): number {
  const findings = drift(root, out);
  for (const f of findings) console.error(`export-migration: ${f}`);
  return findings.length === 0 ? EXIT_OK : EXIT_DRIFT;
}

function writeOutput(root: string, out: ReadonlyMap<string, string>): number {
  const dir = path.join(root, OUT_DIR);
  rmSync(dir, { recursive: true, force: true });
  for (const [name, content] of out) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  console.log(`export-migration: wrote ${String(out.size)} files to ${OUT_DIR}`);
  return EXIT_OK;
}

const program = (args: readonly string[], cwd: string): Op<number, ExportMigrationError> =>
  op<{ errors: ExportMigrationError }>('render-export-migration')(async (ctx) => {
    const rootArg = args.indexOf('--root');
    const root = rootArg === -1 ? cwd : path.resolve(cwd, args[rootArg + 1] ?? '');
    const out = await render(root);
    if (out.kind === 'ok') {
      return args.includes('--check') ? checkOutput(root, out.value) : writeOutput(root, out.value);
    }
    return out.kind === 'failure' ? ctx.fail(out.error) : unreachable(out.kind);
  });

function describe(outcome: Result<number, ExportMigrationError>): string {
  switch (outcome.kind) {
    case 'ok':
      return '';
    case 'failure':
      return outcome.error.message;
    case 'defect':
      return outcome.defect instanceof Error ? outcome.defect.message : String(outcome.defect);
    case 'aborted':
      return outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const outcome = await run(program(args, cwd));
  if (outcome.kind === 'ok') return outcome.value;
  console.error(describe(outcome));
  return EXIT_ERROR;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
