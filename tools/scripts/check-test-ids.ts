import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import { scanTestIds } from './test-id-map.ts';
import type { TestIdMention } from './test-id-map.ts';
import { settleSync } from '@better-effect/kernel';
import { isRecordOrArray } from '@better-effect/kernel/guards';

export const DEFAULT_SPECS_DIR = 'packages/lint/test/rules';
export const SPEC_SUFFIX = '.spec.ts';
export const CATALOGUE_SOURCE = 'packages/lint/src/catalogue.ts';
export const RESERVED_TITLE_TAGS: readonly string[] = ['regression'];
export const RULE_WITHOUT_TEST = 'be/rule-without-test';
export const UNKNOWN_RULE_IN_TEST = 'be/unknown-rule-in-test';

const PREFIX = 'check-test-ids: ';
const EXIT_FAILED = 1;
const EXIT_BAD_INPUT = 2;
const SPECS_FLAG = '--specs';
const KINDS: readonly string[] = ['migrate', 'enforce', 'borrowed'];
const STATUSES: readonly string[] = ['built', 'backlog'];

export interface CatalogueRowFacts {
  readonly id: string;
  readonly kind: 'migrate' | 'enforce' | 'borrowed';
  readonly status: 'built' | 'backlog';
}

export interface TestIdFinding {
  readonly code: typeof RULE_WITHOUT_TEST | typeof UNKNOWN_RULE_IN_TEST;
  readonly id: string;
  readonly location: string | undefined;
}

export interface TestIdCheck {
  readonly findings: readonly TestIdFinding[];
  readonly required: number;
  readonly mapSize: number;
}

type Attempt<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly line: string };

type Parsed =
  | { readonly ok: true; readonly dir: string }
  | { readonly ok: false; readonly line: string };

function isKind(value: unknown): value is CatalogueRowFacts['kind'] {
  return typeof value === 'string' && KINDS.includes(value);
}

function isStatus(value: unknown): value is CatalogueRowFacts['status'] {
  return typeof value === 'string' && STATUSES.includes(value);
}

function rowError(row: unknown, index: number): string | undefined {
  const head = `${CATALOGUE_SOURCE}: row ${String(index)}`;
  if (!isRecordOrArray(row) || typeof row['id'] !== 'string') return `${head} has no string "id"`;
  const named = `${head} (${row['id']})`;
  if (!isKind(row['kind'])) return `${named} has a "kind" outside ${KINDS.join(', ')}`;
  if (!isStatus(row['status'])) return `${named} has a "status" outside ${STATUSES.join(', ')}`;
  return undefined;
}

function toFacts(row: unknown): readonly CatalogueRowFacts[] {
  if (!isRecordOrArray(row)) return [];
  const { id, kind, status } = row;
  return typeof id === 'string' && isKind(kind) && isStatus(status) ? [{ id, kind, status }] : [];
}

export function readCatalogueRows(value: unknown): {
  readonly rows: readonly CatalogueRowFacts[];
  readonly errors: readonly string[];
} {
  if (!Array.isArray(value)) {
    return { rows: [], errors: [`${CATALOGUE_SOURCE} does not export an array CATALOGUE`] };
  }
  const items: readonly unknown[] = value;
  const errors = items.flatMap((row, index) => rowError(row, index) ?? []);
  return errors.length > 0
    ? { rows: [], errors: errors.slice(0, 1) }
    : { rows: items.flatMap(toFacts), errors: [] };
}

export function checkTestIds(
  rows: readonly CatalogueRowFacts[],
  mentions: readonly TestIdMention[],
): TestIdCheck {
  const ids = new Set(rows.map((row) => row.id));
  const required = rows.filter((row) => row.status === 'built' && row.kind !== 'borrowed');
  const proven = new Set(mentions.filter((mention) => mention.proves).map((mention) => mention.id));
  const unknown = mentions
    .filter(
      (mention) =>
        mention.kind === 'title' &&
        !ids.has(mention.id) &&
        !RESERVED_TITLE_TAGS.includes(mention.id),
    )
    .map((mention): TestIdFinding => ({
      code: UNKNOWN_RULE_IN_TEST,
      id: mention.id,
      location: `${mention.file}:${String(mention.line)}`,
    }));
  const without = required
    .filter((row) => !proven.has(row.id))
    .map((row): TestIdFinding => ({ code: RULE_WITHOUT_TEST, id: row.id, location: undefined }));
  return {
    findings: [...unknown, ...without],
    required: required.length,
    mapSize: Array.from(ids).filter((id) => proven.has(id)).length,
  };
}

export function formatFinding(finding: TestIdFinding): string {
  if (finding.code === RULE_WITHOUT_TEST) {
    return `${RULE_WITHOUT_TEST} ${finding.id}: no test that runs names it (DL-69). Add [${finding.id}] to the title of a test that runs, or call runRuleCases('${finding.id}', …) with an active host and non-empty cases`;
  }
  return `${finding.location ?? ''} ${UNKNOWN_RULE_IN_TEST} [${finding.id}] is not a lint catalogue id. Change it to the id of a row in packages/lint/src/catalogue/rows.ts, or drop the brackets; [regression] is the only other bracket tag (Q86)`;
}

function parseArgs(args: readonly string[]): Parsed {
  if (args.length === 0) return { ok: true, dir: DEFAULT_SPECS_DIR };
  const [first, dir, ...rest] = args;
  if (first === SPECS_FLAG && dir === undefined) {
    return { ok: false, line: `${PREFIX}${SPECS_FLAG} needs a folder` };
  }
  if (first === SPECS_FLAG && dir !== undefined && rest.length === 0) return { ok: true, dir };
  const unknown = first === SPECS_FLAG ? rest[0] : first;
  return { ok: false, line: `${PREFIX}unknown argument: ${unknown ?? ''}` };
}

function codeOrText(error: unknown): string {
  return isRecordOrArray(error) && typeof error['code'] === 'string'
    ? error['code']
    : String(error);
}

function attempt<T>(what: string, shown: string, action: () => T): Attempt<T> {
  const result = settleSync(action);
  if (result.kind === 'ok') return { ok: true, value: result.value };
  const error = result.kind === 'defect' ? result.defect : result;
  return { ok: false, line: `${PREFIX}cannot read ${what} ${shown}: ${codeOrText(error)}` };
}

function checkFolder(folder: string, shown: string): string | undefined {
  const stat = lstatSync(folder, { throwIfNoEntry: false });
  if (stat === undefined) return `${PREFIX}spec folder not found: ${shown}`;
  return stat.isDirectory() ? undefined : `${PREFIX}spec path is not a folder: ${shown}`;
}

function specFiles(folder: string): readonly string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(SPEC_SUFFIX))
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .map((relative) => relative.split(path.sep).join('/'))
    .toSorted();
}

function mentionsOf(cwd: string, folder: string, relative: string): readonly TestIdMention[] {
  const resolved = path.resolve(folder, relative);
  const name = path.relative(cwd, resolved).split(path.sep).join('/');
  return scanTestIds(readFileSync(resolved, 'utf8'), name);
}

async function loadRows(cwd: string): Promise<ReturnType<typeof readCatalogueRows>> {
  const loaded: unknown = await import(pathToFileURL(path.resolve(cwd, CATALOGUE_SOURCE)).href);
  return readCatalogueRows(isRecordOrArray(loaded) ? loaded['CATALOGUE'] : undefined);
}

function fail(lines: readonly string[], code: number): number {
  for (const line of lines) console.error(line);
  return code;
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const parsed = parseArgs(args);
  if (!parsed.ok) return fail([parsed.line], EXIT_BAD_INPUT);
  const { dir } = parsed;
  const folder = path.resolve(cwd, dir);
  const checked = attempt('spec folder', dir, () => checkFolder(folder, dir));
  if (!checked.ok) return fail([checked.line], EXIT_BAD_INPUT);
  if (checked.value !== undefined) return fail([checked.value], EXIT_BAD_INPUT);
  const listed = attempt('spec folder', dir, () => specFiles(folder));
  if (!listed.ok) return fail([listed.line], EXIT_BAD_INPUT);
  if (listed.value.length === 0) {
    return fail([`${PREFIX}no *${SPEC_SUFFIX} files under ${dir}`], EXIT_BAD_INPUT);
  }
  const catalogue = await loadRows(cwd);
  if (catalogue.errors.length > 0) return fail(catalogue.errors, EXIT_BAD_INPUT);
  const mentions: TestIdMention[] = [];
  for (const relative of listed.value) {
    const read = attempt('spec file', `${dir}/${relative}`, () =>
      mentionsOf(cwd, folder, relative),
    );
    if (!read.ok) return fail([read.line], EXIT_BAD_INPUT);
    mentions.push(...read.value);
  }
  const check = checkTestIds(catalogue.rows, mentions);
  if (check.findings.length > 0) return fail(check.findings.map(formatFinding), EXIT_FAILED);
  console.log(
    `${PREFIX}${String(check.mapSize)} rule ids named in ${String(listed.value.length)} spec files; all ${String(check.required)} required rules covered`,
  );
  return 0;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
