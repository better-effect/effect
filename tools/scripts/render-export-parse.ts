import path from 'node:path';
import { err, ok } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import { ExportMigrationError } from './export-migration-error.ts';

export const OUT_DIR = 'docs/migration/exports';
export const GUIDE_FILE = 'docs/migration/effect-to-better-effect.md';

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

const SYNC_NOTE = '> Synced from Google Drive';

export const failure = (message: string): Err<ExportMigrationError> =>
  err(new ExportMigrationError({ message }));

export const byText = (a: string, b: string): number => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};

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
        : { ...found, kinds: [...new Set([...found.kinds, ...row.kinds])].toSorted(byText) },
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

export const cell = (text: string): string => text.replaceAll('\n', ' ');
export const row = (cells: readonly string[]): string => `| ${cells.map(cell).join(' | ')} |`;
export const packageOf = (id: string): string => id.split('/')[0] ?? id;
export const stem = (id: string): string => path.posix.basename(id);
export const qualified = (doc: ModuleDoc, name: string): string => `${stem(doc.id)}.${name}`;

function guideCell(doc: ModuleDoc, name: string, guide: ReadonlyMap<string, GuideLink>): string {
  const found = packageOf(doc.id) === 'effect' ? guide.get(qualified(doc, name)) : undefined;
  if (found === undefined || found.anchor === PLACEHOLDER_ANCHOR) return '';
  const toGuide = path.posix.relative(path.posix.dirname(`${OUT_DIR}/${doc.id}.md`), GUIDE_FILE);
  return `[${found.anchor}](${toGuide}#${found.anchor}) (${found.outcome}, ${found.confidence})`;
}

export function groupTable(
  doc: ModuleDoc,
  group: Group,
  guide: ReadonlyMap<string, GuideLink>,
): string[] {
  const rows = doc.rows
    .filter((r) => group.dispositions.includes(r.disposition))
    .toSorted((a, b) => {
      const byName = byText(a.name, b.name);
      return byName === 0 ? byText(a.instead, b.instead) : byName;
    });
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

export function parseBundles(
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

export const text = (value: unknown): string => (typeof value === 'string' ? value : '');
