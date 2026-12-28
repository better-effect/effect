import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import { gitBytesSync } from '@better-effect/tools-io/git';
import {
  addedIds,
  duplicateTestIds,
  formatDuplicate,
  scanTestIds,
  testCasesOf,
} from './test-id-map.ts';
import type { TestCase, TestIdMention } from './test-id-map.ts';
import { settleSync } from '@better-effect/kernel';
import { isRecordOrArray } from '@better-effect/kernel/guards';

export const DEFAULT_SPECS_DIR = 'packages/lint/test/rules';
export const SPEC_SUFFIX = '.spec.ts';
export const CATALOGUE_SOURCE = 'packages/lint/src/catalogue.ts';
export const RESERVED_TITLE_TAGS: readonly string[] = ['regression'];
export const RULE_WITHOUT_TEST = 'be/rule-without-test';
export const UNKNOWN_RULE_IN_TEST = 'be/unknown-rule-in-test';
export const DEFAULT_BASE = 'origin/main';

const PREFIX = 'check-test-ids: ';
const EXIT_FAILED = 1;
const EXIT_BAD_INPUT = 2;
const SPECS_FLAG = '--specs';
const CHANGED_FLAG = '--changed';
const BASE_FLAG = '--base';
const SPEC_PATHSPEC = `*${SPEC_SUFFIX}`;
const GIT_VARIABLE_PREFIX = 'GIT_';
const NEWLINE = 10;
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

interface SpecTrees {
  readonly before: readonly TestCase[];
  readonly after: readonly TestCase[];
  readonly changed: readonly string[];
  readonly fork: string;
}

type Attempt<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly line: string };

type Parsed =
  | { readonly ok: true; readonly kind: 'specs'; readonly dir: string }
  | { readonly ok: true; readonly kind: 'changed'; readonly base: string }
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

function gitRead(cwd: string, args: readonly string[], input?: string): Attempt<Buffer> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith(GIT_VARIABLE_PREFIX)),
  );
  const result = gitBytesSync(cwd, args, { env, input });
  if (result.kind === 'ok') return { ok: true, value: result.value };
  const reason = result.kind === 'failure' ? result.error.message : result.kind;
  return { ok: false, line: `${PREFIX}${reason}` };
}

function gitFiles(cwd: string, args: readonly string[]): Attempt<readonly string[]> {
  const read = gitRead(cwd, [...args, '--', SPEC_PATHSPEC]);
  if (!read.ok) return read;
  const names = read.value.toString('utf8').split('\0');
  return { ok: true, value: names.filter((name) => name !== '') };
}

function blobTexts(output: Buffer, files: readonly string[]): ReadonlyMap<string, string> {
  const texts = new Map<string, string>();
  let at = 0;
  for (const file of files) {
    const end = output.indexOf(NEWLINE, at);
    const size = /^[0-9a-f]+ blob (\d+)$/u.exec(output.toString('utf8', at, end))?.[1];
    at = end + 1;
    if (size === undefined) continue;
    texts.set(file, output.toString('utf8', at, at + Number(size)));
    at += Number(size) + 1;
  }
  return texts;
}

function textsAt(
  cwd: string,
  commit: string,
  files: readonly string[],
): Attempt<ReadonlyMap<string, string>> {
  if (files.length === 0) return { ok: true, value: new Map() };
  const input = `${files.map((file) => `${commit}:${file}`).join('\n')}\n`;
  const read = gitRead(cwd, ['cat-file', '--batch'], input);
  return read.ok ? { ok: true, value: blobTexts(read.value, files) } : read;
}

function casesIn(texts: ReadonlyMap<string, string>): readonly TestCase[] {
  return [...texts].flatMap(([file, text]) => testCasesOf(text, file));
}

function worktreeTexts(
  cwd: string,
  files: readonly string[],
): Attempt<ReadonlyMap<string, string>> {
  return attempt('spec files of', cwd, () => {
    const present = files.filter((file) => existsSync(path.join(cwd, file)));
    return new Map(present.map((file) => [file, readFileSync(path.join(cwd, file), 'utf8')]));
  });
}

function branchTrees(cwd: string, base: string): Attempt<SpecTrees> {
  const merge = gitRead(cwd, ['merge-base', base, 'HEAD']);
  if (!merge.ok) return merge;
  const fork = merge.value.toString('utf8').trim();
  const tracked = gitFiles(cwd, ['diff', '--name-only', '-z', '--no-renames', fork]);
  if (!tracked.ok) return tracked;
  const untracked = gitFiles(cwd, ['ls-files', '-z', '--others', '--exclude-standard']);
  if (!untracked.ok) return untracked;
  const changed = [...tracked.value, ...untracked.value];
  const before = textsAt(cwd, fork, changed);
  if (!before.ok) return before;
  const after = worktreeTexts(cwd, changed);
  if (!after.ok) return after;
  const value = { before: casesIn(before.value), after: casesIn(after.value), changed, fork };
  return { ok: true, value };
}

function otherCases(
  cwd: string,
  base: string,
  trees: SpecTrees,
  ids: ReadonlySet<string>,
): Attempt<readonly TestCase[]> {
  const moved = gitFiles(cwd, ['diff', '--name-only', '-z', '--no-renames', trees.fork, base]);
  if (!moved.ok) return moved;
  const onBase = textsAt(cwd, base, moved.value);
  if (!onBase.ok) return onBase;
  const patterns = [...ids].flatMap((id) => ['-e', `[${id}]`]);
  const named = gitFiles(cwd, ['grep', '-l', '-z', '--untracked', '-F', ...patterns]);
  if (!named.ok) return named;
  const skipped = new Set([...trees.changed, ...moved.value]);
  const kept = worktreeTexts(
    cwd,
    named.value.filter((file) => !skipped.has(file)),
  );
  if (!kept.ok) return kept;
  const branch = new Set(trees.changed);
  const known = new Set(
    [...trees.before, ...trees.after].map(({ file, title }) => `${file} ${title}`),
  );
  const arrived = casesIn(onBase.value).filter(
    ({ file, title }) => !branch.has(file) || !known.has(`${file} ${title}`),
  );
  return { ok: true, value: [...casesIn(kept.value), ...arrived] };
}

function checkChanged(cwd: string, base: string): number {
  const trees = branchTrees(cwd, base);
  if (!trees.ok) return fail([trees.line], EXIT_BAD_INPUT);
  const ids = addedIds(trees.value.before, trees.value.after);
  const others =
    ids.size === 0 ? { ok: true as const, value: [] } : otherCases(cwd, base, trees.value, ids);
  if (!others.ok) return fail([others.line], EXIT_BAD_INPUT);
  const found = duplicateTestIds({
    ...trees.value,
    others: others.value,
  });
  if (found.length > 0) {
    return fail(found.map(formatDuplicate), EXIT_FAILED);
  }
  console.log(`${PREFIX}${String(ids.size)} added test ids, 0 duplicates`);
  return 0;
}

function parseChanged(args: readonly string[]): Parsed {
  const [flag, base, ...rest] = args;
  if (flag === undefined) return { ok: true, kind: 'changed', base: DEFAULT_BASE };
  if (flag !== BASE_FLAG) return { ok: false, line: `${PREFIX}unknown argument: ${flag}` };
  if (base === undefined) return { ok: false, line: `${PREFIX}${BASE_FLAG} needs a commit` };
  const [extra] = rest;
  return extra === undefined
    ? { ok: true, kind: 'changed', base }
    : { ok: false, line: `${PREFIX}unknown argument: ${extra}` };
}

function parseArgs(args: readonly string[]): Parsed {
  if (args.length === 0) return { ok: true, kind: 'specs', dir: DEFAULT_SPECS_DIR };
  const [first, dir, ...rest] = args;
  if (first === CHANGED_FLAG) return parseChanged(args.slice(1));
  if (first === SPECS_FLAG && dir === undefined) {
    return { ok: false, line: `${PREFIX}${SPECS_FLAG} needs a folder` };
  }
  if (first === SPECS_FLAG && dir !== undefined && rest.length === 0) {
    return { ok: true, kind: 'specs', dir };
  }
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
  return { ok: false, line: `${PREFIX}cannot read ${what} ${shown}: ${codeOrText(result.defect)}` };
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

async function checkSpecs(cwd: string, dir: string): Promise<number> {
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

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const parsed = parseArgs(args);
  if (!parsed.ok) return fail([parsed.line], EXIT_BAD_INPUT);
  return parsed.kind === 'changed' ? checkChanged(cwd, parsed.base) : checkSpecs(cwd, parsed.dir);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
