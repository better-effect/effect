import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { settleSync } from '@better-effect/core';
import { rowOf } from '@better-effect/lint';
import type { CatalogueRow } from '@better-effect/lint';
import type { InternalSetting } from '@better-effect/lint/internal';
import { isRecord } from '@better-effect/kernel/guards';
import { configAt, repoLint } from '@better-effect/tools-lint-config';
import { runEntry } from './entry.ts';

export interface RulesPageMessage {
  readonly what: string;
  readonly fix: string;
}

export interface RulesPageInternal {
  readonly gate: string;
  readonly level: string;
  readonly files?: readonly string[];
  readonly reason?: string;
}

export interface RulesPageRow {
  readonly id: string;
  readonly kind: string;
  readonly severity: string;
  readonly fix: string;
  readonly presets: readonly string[];
  readonly status: string;
  readonly messages: Readonly<Record<string, RulesPageMessage>>;
  readonly internal?: readonly RulesPageInternal[];
}

export type RepositoryRow = Pick<RulesPageRow, 'id' | 'internal'>;

interface OffAtRoot {
  readonly id: string;
  readonly reason: string;
}

export type RulesPage =
  | { readonly kind: 'page'; readonly text: string }
  | { readonly kind: 'incomplete'; readonly ids: readonly string[] };

const WRITE_COMMAND = 'pnpm nx run tools:rules-page';
const USAGE =
  'usage: render-rules-page.ts --root <folder> --catalogue <file> --config <file> --page <file> (--check | --write) [--file <path>]';
const BUILT = 'built';
const BORROWED = 'borrowed';
const AUTOFIXES: ReadonlyMap<string, string> = new Map([
  ['fix', 'applied by `--fix`'],
  ['suggestion', 'editor suggestion'],
]);
const NO_AUTOFIX = 'none';
const OFF_AT_ROOT_TITLE = '## Rules that warn at the repository root';
const OFF_AT_ROOT_HEADER = Object.freeze(['| Rule | Reason |', '| --- | --- |']);
const RUN_COMMANDS =
  'eslint --max-warnings 0 .\noxlint --max-warnings 0 .\nrslint --max-warnings 0 .';
const QUIET_WARNING =
  'Run a preset with every warning counted, as shown. Never pass `--quiet`: it hides the rules that report as warnings, so a run can pass with checks switched off.';
const SPEC_RULES_NOTE =
  'The test files of this repository also run eight `jest/*` rules on `@rstest/core` tests: `jest/` is the name of the lint plugin, not of the test runner.';
const PRESETS_NOTE =
  'The `Presets:` line of a rule names the presets that list it. `recommended-type-checked` also runs every rule of `recommended`, `strict-type-checked` also runs every rule of `strict`, and `adopt` runs every rule of `strict` as a warning.';
const CODE_SPAN = Object.freeze(/(`[^`]*`)/);
const FAILED = 1;
const MISUSED = 2;

type Mode = '--check' | '--write';

interface Command {
  readonly mode: Mode;
  readonly root: string;
  readonly catalogue: string;
  readonly config: string;
  readonly page: string;
  readonly file: string | undefined;
}

function isBlankFix(message: RulesPageMessage): boolean {
  return message.fix.trim() === '';
}

function isIncomplete(row: RulesPageRow): boolean {
  const messages = Object.values(row.messages);
  return messages.length === 0 || messages.some(isBlankFix);
}

function readable(text: string): string {
  return text
    .split(CODE_SPAN)
    .map((part, index) => (index % 2 === 1 ? part : part.replaceAll('<', '\\<')))
    .join('');
}

function factsOf(row: RulesPageRow): string {
  const presets = row.presets.length === 0 ? 'none' : row.presets.join(', ');
  const autofix = AUTOFIXES.get(row.fix) ?? NO_AUTOFIX;
  const facts = `Severity: ${row.severity}. Autofix: ${autofix}. Presets: ${presets}.`;
  return row.kind === BORROWED ? `${facts} A configured third-party rule.` : facts;
}

function sectionOf(row: RulesPageRow): string {
  const messages = Object.values(row.messages).map(
    ({ what, fix }) => `- ${readable(what)}\n  - Fix: ${readable(fix)}`,
  );
  return [`## ${row.id}`, factsOf(row), messages.join('\n')].join('\n\n');
}

function introOf(count: number): string {
  return [
    '---\ntitle: Lint rules\n---',
    `This page lists the ${String(count)} rules of the better-effect lint catalogue. It is generated from that catalogue, so do not edit it by hand: run \`${WRITE_COMMAND}\`.`,
    QUIET_WARNING,
    SPEC_RULES_NOTE,
    PRESETS_NOTE,
    `\`\`\`sh\n${RUN_COMMANDS}\n\`\`\``,
  ].join('\n\n');
}

function byID(left: RepositoryRow, right: RepositoryRow): number {
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

function reasonOf(setting: RulesPageInternal): string {
  const files = setting.files ?? [];
  const where = files.length === 0 ? '' : `; in ${files.map((file) => `\`${file}\``).join(', ')}`;
  return `${setting.reason ?? ''}${where}`;
}

function warnAtRootOf(row: RepositoryRow): readonly OffAtRoot[] {
  return (row.internal ?? [])
    .filter(
      (candidate) =>
        candidate.gate === 'root' &&
        candidate.level === 'warn' &&
        candidate.reason !== undefined &&
        candidate.reason !== '',
    )
    .map((setting) => ({ id: row.id, reason: reasonOf(setting) }));
}

function warnAtRootTable(entries: readonly OffAtRoot[]): string {
  const lines = entries.map(
    ({ id, reason }) => `| \`${id}\` | ${readable(reason).replaceAll('|', '\\|')} |`,
  );
  return [OFF_AT_ROOT_TITLE, '', ...OFF_AT_ROOT_HEADER, ...lines].join('\n');
}

const TABLE_CELL_SPLIT = Object.freeze(/(?<!\\)\|/);
const SEPARATOR_CELL = Object.freeze(/^-+$/);

function cellsOf(line: string): readonly string[] {
  return line
    .slice(1, -1)
    .split(TABLE_CELL_SPLIT)
    .map((cell) => cell.trim());
}

function alignedTable(lines: readonly string[]): readonly string[] {
  const rows = lines.map(cellsOf);
  const widths = (rows[0] ?? []).map((_, column) =>
    Math.max(3, ...rows.map((cells) => (cells[column] ?? '').length)),
  );
  return rows.map((cells) => {
    const padded = widths.map((width, column) => {
      const cell = cells[column] ?? '';
      return SEPARATOR_CELL.test(cell) ? '-'.repeat(width) : cell.padEnd(width);
    });
    return `| ${padded.join(' | ')} |`;
  });
}

function alignTables(text: string): string {
  const out: string[] = [];
  let table: string[] = [];
  const flush = (): void => {
    out.push(...alignedTable(table));
    table = [];
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('|')) {
      table.push(line);
    } else {
      if (table.length > 0) flush();
      out.push(line);
    }
  }
  if (table.length > 0) flush();
  return out.join('\n');
}

export function renderRulesPage(
  rows: readonly RulesPageRow[],
  repositoryRows: readonly RepositoryRow[] = [],
): RulesPage {
  const built = rows.filter((row) => row.status === BUILT).toSorted(byID);
  const incomplete = built.filter(isIncomplete).map((row) => row.id);
  if (incomplete.length > 0) return { kind: 'incomplete', ids: incomplete };
  const offAtRoot = [...built, ...repositoryRows].toSorted(byID).flatMap(warnAtRootOf);
  const offBlocks = offAtRoot.length === 0 ? [] : [warnAtRootTable(offAtRoot)];
  const blocks = [introOf(built.length), ...offBlocks, ...built.map(sectionOf)];
  return { kind: 'page', text: `${blocks.join('\n\n')}\n` };
}

function isMessage(value: unknown): boolean {
  return isRecord(value) && typeof value['what'] === 'string' && typeof value['fix'] === 'string';
}

function isInternal(value: unknown): boolean {
  return isRecord(value) && typeof value['gate'] === 'string' && typeof value['level'] === 'string';
}

function isRow(value: unknown): value is RulesPageRow {
  if (!isRecord(value)) return false;
  const texts = ['id', 'kind', 'severity', 'fix', 'status'];
  const { presets, messages, internal } = value;
  return (
    texts.every((key) => typeof value[key] === 'string') &&
    Array.isArray(presets) &&
    presets.every((preset) => typeof preset === 'string') &&
    isRecord(messages) &&
    Object.values(messages).every(isMessage) &&
    (internal === undefined || (Array.isArray(internal) && internal.every(isInternal)))
  );
}

async function catalogueRows(file: string): Promise<readonly RulesPageRow[] | undefined> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  const rows: unknown = isRecord(loaded) ? loaded['CATALOGUE'] : undefined;
  return Array.isArray(rows) && rows.every(isRow) ? rows : undefined;
}

type SettingsOf = (row: CatalogueRow) => readonly InternalSetting[];

const withRepoSettings =
  (settingsOf: SettingsOf) =>
  (row: RulesPageRow): RulesPageRow => {
    if (row.internal !== undefined) return row;
    const found = rowOf(row.id);
    return { ...row, internal: found === undefined ? [] : settingsOf(found) };
  };

function commandOf(args: readonly string[]): Command | undefined {
  const parsed = settleSync(() =>
    parseArgs({
      args: [...args],
      options: {
        root: { type: 'string' },
        catalogue: { type: 'string' },
        config: { type: 'string' },
        page: { type: 'string' },
        file: { type: 'string' },
        check: { type: 'boolean', default: false },
        write: { type: 'boolean', default: false },
      },
    }),
  );
  if (parsed.kind !== 'ok') return undefined;
  const {
    root = '',
    catalogue = '',
    config = '',
    page = '',
    file,
    check,
    write,
  } = parsed.value.values;
  if ([root, catalogue, config, page, file].includes('') || check === write) return undefined;
  return { mode: check ? '--check' : '--write', root, catalogue, config, page, file };
}

function report(problem: string, status: number): number {
  console.error(`render-rules-page: ${problem}`);
  return status;
}

function apply(mode: Mode, target: string, text: string): number {
  if (mode === '--write') {
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
    console.log(`render-rules-page: wrote ${target}`);
    return 0;
  }
  if (existsSync(target) && readFileSync(target, 'utf8') === text) return 0;
  return report(`${target} differs from the catalogue; run ${WRITE_COMMAND}`, FAILED);
}

export async function runRulesPage(args: readonly string[]): Promise<number> {
  const command = commandOf(args);
  if (command === undefined) return report(USAGE, MISUSED);
  const root = path.resolve(command.root);
  const rows = await catalogueRows(path.resolve(root, command.catalogue));
  if (rows === undefined) {
    return report(`${command.catalogue} has no usable CATALOGUE array`, FAILED);
  }
  const config = await configAt(path.resolve(root, command.config));
  if (config === undefined) return report(`${command.config} exports no LINT_CONFIG`, FAILED);
  const page = renderRulesPage(
    rows.map(withRepoSettings(repoLint(root, config).settingsOf)),
    config.borrowed,
  );
  if (page.kind === 'incomplete') {
    return report(`rules without a message or a fix: ${page.ids.join(', ')}`, FAILED);
  }
  const target =
    command.file === undefined ? path.resolve(root, command.page) : path.resolve(command.file);
  return apply(command.mode, target, alignTables(page.text));
}

if (process.argv[1] === import.meta.filename) {
  runEntry(async () => runRulesPage(process.argv.slice(2)));
}
