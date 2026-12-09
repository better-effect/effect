import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { NamedError, panic, settleSync } from '@better-effect/kernel';
import ts from 'typescript';
import { isIdentifier } from './airlocks/ts-nodes.ts';
import { isCallExpression } from './airlocks/ts-syntax.ts';

export type RowKind = 'spec' | 'open' | 'na';

export interface LedgerRow {
  readonly id: string;
  readonly kind: RowKind;
}

export class RowParseError extends NamedError('RowParseError')<{
  readonly message: string;
  readonly location: string;
}> {}

export class CoverageUsageError extends NamedError('CoverageUsageError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export const LEDGER_ID_PATTERN = /^B-[A-Za-z0-9-]+$/;

function isRowKind(value: unknown): value is RowKind {
  return value === 'spec' || value === 'open' || value === 'na';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseRows(text: string, file: string): readonly LedgerRow[] {
  const rows: LedgerRow[] = [];
  text.split('\n').forEach((raw, index) => {
    if (raw.trim() === '') {
      return;
    }
    const location = `${file}:${String(index + 1)}`;
    const parsed = settleSync((): unknown => JSON.parse(raw));
    if (parsed.kind !== 'ok') {
      return panic(new RowParseError({ message: `${location}: invalid JSON`, location }));
    }
    const value = parsed.value;
    const id = isRecord(value) ? value['id'] : undefined;
    const kind = isRecord(value) ? value['kind'] : undefined;
    if (typeof id !== 'string' || !LEDGER_ID_PATTERN.test(id) || !isRowKind(kind)) {
      return panic(
        new RowParseError({
          message: `${location}: row needs a valid "id" and "kind"`,
          location,
        }),
      );
    }
    rows.push({ id, kind });
  });
  return rows;
}

export function scanSpecIds(text: string): readonly string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\[(B-[A-Za-z0-9-]+)\]/g)) {
    const id = match[1];
    if (id !== undefined) {
      found.add(id);
    }
  }
  return [...found];
}

export interface PackageCoverage {
  readonly name: string;
  readonly enforced: boolean;
  readonly spec: number;
  readonly covered: number;
  readonly allowed: number;
  readonly uncovered: readonly string[];
  readonly open: number;
  readonly na: number;
}

export interface CoverageInput {
  readonly rowsByPackage: ReadonlyMap<string, readonly LedgerRow[]>;
  readonly specIds: ReadonlySet<string>;
  readonly allowed: ReadonlySet<string>;
  readonly enforced: ReadonlySet<string>;
}

function coverageOf(
  name: string,
  rows: readonly LedgerRow[],
  input: CoverageInput,
): PackageCoverage {
  const tally = { spec: 0, covered: 0, allowed: 0, open: 0, na: 0 };
  const uncovered: string[] = [];
  for (const row of rows) {
    tallyRow(row, input, tally, uncovered);
  }
  return {
    name,
    enforced: input.enforced.has(name),
    spec: tally.spec,
    covered: tally.covered,
    allowed: tally.allowed,
    uncovered,
    open: tally.open,
    na: tally.na,
  };
}

interface Tally {
  spec: number;
  covered: number;
  allowed: number;
  open: number;
  na: number;
}

function tallyRow(row: LedgerRow, input: CoverageInput, tally: Tally, uncovered: string[]): void {
  if (row.kind === 'open') {
    tally.open++;
    return;
  }
  if (row.kind === 'na') {
    tally.na++;
    return;
  }
  tally.spec++;
  if (input.specIds.has(row.id)) {
    tally.covered++;
  } else if (input.allowed.has(row.id)) {
    tally.allowed++;
  } else {
    uncovered.push(row.id);
  }
}

export function computeCoverage(input: CoverageInput): readonly PackageCoverage[] {
  const result: PackageCoverage[] = [];
  for (const [name, rows] of input.rowsByPackage) {
    result.push(coverageOf(name, rows, input));
  }
  return result.toSorted((a, b) => a.name.localeCompare(b.name));
}

export const DEFAULT_ROWS_DIR = 'ai-plans/rows';
export const DEFAULT_LEDGER = 'docs/specs/behaviour-ledger-all.jsonl';
export const DEFAULT_ALLOW_FILE = 'docs/specs/out-of-scope.json';
export const DEFAULT_ENFORCED_FILE = 'tools/scripts/coverage-enforced.json';
export const DEFAULT_PACKAGES_ROOT = 'packages';

export const OUT_OF_SCOPE_PREFIX = 'out-of-scope-';

const ROWS_SUFFIX = '.jsonl';
const SPEC_SUFFIX = '.spec.ts';
const TEST_FOLDER = 'test';

const VALUE_FLAGS: ReadonlySet<string> = new Set([
  '--rows',
  '--ledger',
  '--allow',
  '--enforced',
  '--packages-root',
  '--base',
]);

interface Options {
  readonly rows: string;
  readonly ledger: string;
  readonly allow: string;
  readonly enforced: string;
  readonly packagesRoot: string;
  readonly base: string | undefined;
  readonly json: boolean;
}

function optionsFrom(values: ReadonlyMap<string, string>, json: boolean): Options {
  return {
    rows: values.get('--rows') ?? DEFAULT_ROWS_DIR,
    ledger: values.get('--ledger') ?? DEFAULT_LEDGER,
    allow: values.get('--allow') ?? DEFAULT_ALLOW_FILE,
    enforced: values.get('--enforced') ?? DEFAULT_ENFORCED_FILE,
    packagesRoot: values.get('--packages-root') ?? DEFAULT_PACKAGES_ROOT,
    base: values.get('--base'),
    json,
  };
}

function storeValueFlag(
  values: Map<string, string>,
  arg: string,
  value: string | undefined,
): string | undefined {
  if (!VALUE_FLAGS.has(arg)) {
    return `unknown argument: ${arg}`;
  }
  if (value === undefined) {
    return `missing value for ${arg}`;
  }
  values.set(arg, value);
  return undefined;
}

function parseArgs(args: readonly string[]): Options | string {
  const values = new Map<string, string>();
  let json = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (arg === '--json') {
      json = true;
      continue;
    }
    const problem = storeValueFlag(values, arg, args[index + 1]);
    if (problem !== undefined) {
      return problem;
    }
    index++;
  }
  return optionsFrom(values, json);
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function listFrom(
  data: unknown,
  source: string,
  key: string,
  pick: (entry: unknown) => string | undefined,
): string[] {
  const list = isRecord(data) ? data[key] : undefined;
  if (!Array.isArray(list)) {
    return panic(new CoverageUsageError({ message: `${source}: expected a "${key}" array` }));
  }
  const entries: readonly unknown[] = list;
  return entries.map((entry) => {
    const picked = pick(entry);
    if (picked === undefined) {
      return panic(new CoverageUsageError({ message: `${source}: invalid entry in "${key}"` }));
    }
    return picked;
  });
}

function readList(
  file: string,
  key: string,
  pick: (entry: unknown) => string | undefined,
): string[] {
  return existsSync(file) ? listFrom(readJson(file), file, key, pick) : [];
}

function allowedId(entry: unknown): string | undefined {
  return isRecord(entry) && typeof entry['id'] === 'string' ? entry['id'] : undefined;
}

function findSpecFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) {
    return;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findSpecFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(SPEC_SUFFIX)) {
      out.push(full);
    }
  }
}

function discoverSpecFiles(packagesRoot: string): readonly string[] {
  const files: string[] = [];
  if (!existsSync(packagesRoot)) {
    return files;
  }
  for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      findSpecFiles(path.join(packagesRoot, entry.name, TEST_FOLDER), files);
    }
  }
  return files.toSorted();
}

function formatPackage(item: PackageCoverage): string[] {
  const pending = !item.enforced && item.uncovered.length > 0 ? ' (pending)' : '';
  const lines = [
    `${item.name}: ${String(item.covered)}/${String(item.spec)} spec rows covered${pending}, ${String(item.allowed)} allowed, ${String(item.open)} open, ${String(item.na)} na`,
  ];
  for (const id of item.enforced ? item.uncovered : []) {
    lines.push(`  ${id}`);
  }
  return lines;
}

interface Paths {
  readonly cwd: string;
  readonly resolve: (target: string) => string;
  readonly display: (target: string) => string;
}

function collectSpecIds(
  options: Options,
  paths: Paths,
  ledgerIds: ReadonlySet<string>,
  errors: string[],
): Set<string> {
  const specIds = new Set<string>();
  for (const file of discoverSpecFiles(paths.resolve(options.packagesRoot))) {
    for (const id of scanSpecIds(readFileSync(file, 'utf8'))) {
      specIds.add(id);
      if (!ledgerIds.has(id)) {
        errors.push(`unknown ledger id ${id} in ${path.relative(paths.cwd, file)}`);
      }
    }
  }
  return specIds;
}

function isRowsFile(name: string): boolean {
  return name.endsWith(ROWS_SUFFIX) && !name.startsWith(OUT_OF_SCOPE_PREFIX);
}

function packageOfRows(name: string): string {
  return name.slice(0, -ROWS_SUFFIX.length);
}

function loadRowsByPackage(options: Options, paths: Paths): Map<string, readonly LedgerRow[]> {
  const rowsByPackage = new Map<string, readonly LedgerRow[]>();
  const rowsDir = paths.resolve(options.rows);
  if (!existsSync(rowsDir)) {
    console.warn(`warning: rows not found at ${options.rows}; coverage skipped`);
    return rowsByPackage;
  }
  for (const name of readdirSync(rowsDir).toSorted().filter(isRowsFile)) {
    const file = path.join(rowsDir, name);
    rowsByPackage.set(
      packageOfRows(name),
      parseRows(readFileSync(file, 'utf8'), path.relative(paths.cwd, file)),
    );
  }
  return rowsByPackage;
}

const CREDITED_MODIFIERS: ReadonlySet<string> = new Set([
  'only',
  'each',
  'concurrent',
  'sequential',
]);
const TEST_CALLEES: ReadonlySet<string> = new Set(['it', 'test']);
const SUITE_CALLEE = 'describe';
const COMPUTED_MODIFIER = '[]';

function calleeNames(node: ts.Expression): readonly string[] {
  if (isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) {
    return [...calleeNames(node.expression), node.name.text];
  }
  if (ts.isElementAccessExpression(node)) {
    return [...calleeNames(node.expression), COMPUTED_MODIFIER];
  }
  if (isCallExpression(node)) return calleeNames(node.expression);
  return ts.isTaggedTemplateExpression(node) ? calleeNames(node.tag) : [];
}

function creditedChain(names: readonly string[]): boolean {
  return names.slice(1).every((name) => CREDITED_MODIFIERS.has(name));
}

function titleTexts(node: ts.Expression | undefined): readonly string[] {
  if (node === undefined) return [];
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (!ts.isTemplateExpression(node)) return [];
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
}

function scanTitleIds(text: string, file: string): readonly string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (isCallExpression(node)) {
      const names = calleeNames(node.expression);
      const [first = ''] = names;
      if (first === SUITE_CALLEE && !creditedChain(names)) return;
      if (TEST_CALLEES.has(first) && creditedChain(names)) {
        found.push(...titleTexts(node.arguments[0]).flatMap(scanSpecIds));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS));
  return found;
}

const GIT_MAX_BUFFER_BYTES = 268_435_456;
const SHOWN_HASH_LENGTH = 12;
const REGULAR_FILE_MODES: ReadonlySet<string> = new Set(['100644', '100755']);
const SYMBOLIC_LINK_MODE = '120000';
const GIT_LINE_END = /\n$/;

const REPOSITORY_LOCAL_VARIABLES: ReadonlySet<string> = new Set([
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_CONFIG',
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_PARAMETERS',
  'GIT_DIR',
  'GIT_GRAFT_FILE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_OBJECT_DIRECTORY',
  'GIT_PREFIX',
  'GIT_REPLACE_REF_BASE',
  'GIT_SHALLOW_FILE',
  'GIT_WORK_TREE',
]);
const INJECTED_CONFIG = /^GIT_CONFIG_(?:KEY|VALUE)_\d+$/;

function ownCheckoutEnvironment(): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(
    ([name]) => !REPOSITORY_LOCAL_VARIABLES.has(name) && !INJECTED_CONFIG.test(name),
  );
  return Object.fromEntries(kept);
}

function git(dir: string, args: readonly string[], input = ''): Buffer {
  return execFileSync('git', ['-C', dir, '--literal-pathspecs', ...args], {
    input,
    stdio: 'pipe',
    maxBuffer: GIT_MAX_BUFFER_BYTES,
    env: ownCheckoutEnvironment(),
  });
}

function gitComplaint(error: unknown): string {
  const stderr = isRecord(error) ? error['stderr'] : undefined;
  return Buffer.isBuffer(stderr) ? stderr.toString('utf8').trim() : '';
}

function mergeBase(cwd: string, ref: string): string {
  const settled = settleSync(() =>
    git(cwd, ['merge-base', '--end-of-options', ref, 'HEAD']).toString('utf8').trim(),
  );
  if (settled.kind === 'ok') return settled.value;
  const problem = `--base ${ref}: no merge base with HEAD; fetch the ref first (git fetch origin main)`;
  const cause = settled.kind === 'defect' ? settled.defect : settled;
  return panic(
    new CoverageUsageError({ message: [problem, gitComplaint(cause)].join('\n').trim(), cause }),
  );
}

interface Base {
  readonly top: string;
  readonly sha: string;
}

interface TreeRecord {
  readonly mode: string;
  readonly oid: string;
  readonly path: string;
}

function treeRecords(output: string): readonly TreeRecord[] {
  return output
    .split('\0')
    .filter((record) => record !== '')
    .map((record) => {
      const tab = record.indexOf('\t');
      const [mode = '', , oid = ''] = record.slice(0, tab).split(' ');
      return { mode, oid, path: record.slice(tab + 1) };
    });
}

function listTree(base: Base, args: readonly string[]): readonly TreeRecord[] {
  return treeRecords(git(base.top, ['ls-tree', '-z', base.sha, ...args]).toString('utf8'));
}

function treeEntry(base: Base, treePath: string): TreeRecord | undefined {
  return listTree(base, ['--', treePath]).find((record) => record.path === treePath);
}

function treeListing(base: Base, folder: string, recursive: boolean): readonly TreeRecord[] {
  const prefix = folder === '' ? '' : `${folder}/`;
  const pathspec = prefix === '' ? [] : ['--', prefix];
  return listTree(base, [...(recursive ? ['-r'] : []), ...pathspec])
    .filter((record) => REGULAR_FILE_MODES.has(record.mode))
    .map((record) => ({ ...record, path: record.path.slice(prefix.length) }));
}

function readBlobs(
  base: Base,
  records: readonly TreeRecord[],
): readonly (readonly [string, string])[] {
  const request = records.map((record) => `${record.oid}\n`).join('');
  const output = git(base.top, ['cat-file', '--batch'], request);
  let at = 0;
  return records.map((record) => {
    const end = output.indexOf('\n', at);
    const [, type, size] = output.toString('utf8', at, end).split(' ');
    if (type !== 'blob') {
      return panic(
        new CoverageUsageError({
          message: `git cat-file: ${record.path} is no file at the base`,
        }),
      );
    }
    at = end + 1 + Number(size) + 1;
    return [record.path, output.toString('utf8', end + 1, at - 1)] as const;
  });
}

interface TreePaths {
  readonly rows: string;
  readonly allow: string;
  readonly packagesRoot: string;
}

function ancestorsOf(target: string): readonly string[] {
  const parent = path.dirname(target);
  return parent === target ? [target] : [...ancestorsOf(parent), target];
}

interface Inside {
  readonly root: string;
  readonly treePath: string;
}

function insideRepository(top: string, target: string): Inside | undefined {
  const real = realpathSync(top);
  const root = ancestorsOf(target).find((dir) => existsSync(dir) && realpathSync(dir) === real);
  if (root === undefined) return undefined;
  return { root, treePath: path.relative(root, target).split(path.sep).join('/') };
}

function prefixesOf(treePath: string): readonly string[] {
  const parts = treePath === '' ? [] : treePath.split('/');
  return parts.map((_part, index) => parts.slice(0, index + 1).join('/'));
}

function linkOnPath(base: Base, inside: Inside): string | undefined {
  for (const component of prefixesOf(inside.treePath)) {
    const here = lstatSync(path.join(inside.root, component), { throwIfNoEntry: false });
    if (here?.isSymbolicLink() === true) return `${component} (in the working tree)`;
    if (treeEntry(base, component)?.mode === SYMBOLIC_LINK_MODE)
      return `${component} (at the base)`;
  }
  return undefined;
}

function ratchetPath(base: Base, paths: Paths, option: string, value: string): string {
  const inside = insideRepository(base.top, paths.resolve(value));
  if (inside === undefined) {
    return panic(
      new CoverageUsageError({
        message: `--base: ${option} ${value} is outside the repository; it has no base version`,
      }),
    );
  }
  const link = linkOnPath(base, inside);
  if (link !== undefined) {
    return panic(
      new CoverageUsageError({
        message: `--base: ${option} ${value} goes through the symbolic link ${link}; ratchet paths must be real paths inside the repository`,
      }),
    );
  }
  return inside.treePath;
}

type Side = Omit<CoverageInput, 'enforced'>;

function titleIds(files: readonly (readonly [string, string])[]): ReadonlySet<string> {
  return new Set(files.flatMap(([file, text]) => scanTitleIds(text, file)));
}

function isSpecPath(file: string): boolean {
  const [, folder, ...rest] = file.split('/');
  return folder === TEST_FOLDER && rest.length > 0 && file.endsWith(SPEC_SUFFIX);
}

function baseRows(base: Base, folder: string): Side['rowsByPackage'] {
  const records = treeListing(base, folder, false).filter((record) => isRowsFile(record.path));
  const shown = base.sha.slice(0, SHOWN_HASH_LENGTH);
  return new Map(
    readBlobs(base, records).map(([name, text]) => [
      packageOfRows(name),
      parseRows(text, `${shown}:${path.posix.join(folder, name)}`),
    ]),
  );
}

function baseAllowed(base: Base, file: string): ReadonlySet<string> {
  const entry = treeEntry(base, file);
  const records = entry !== undefined && REGULAR_FILE_MODES.has(entry.mode) ? [entry] : [];
  const source = `${base.sha.slice(0, SHOWN_HASH_LENGTH)}:${file}`;
  return new Set(
    readBlobs(base, records).flatMap(([, text]) =>
      listFrom(JSON.parse(text), source, 'rows', allowedId),
    ),
  );
}

function baseSide(base: Base, tree: TreePaths): Side {
  const specs = treeListing(base, tree.packagesRoot, true).filter((record) =>
    isSpecPath(record.path),
  );
  return {
    rowsByPackage: baseRows(base, tree.rows),
    allowed: baseAllowed(base, tree.allow),
    specIds: titleIds(readBlobs(base, specs)),
  };
}

function pendingRows(side: Side): ReadonlyMap<string, readonly string[]> {
  const coverage = computeCoverage({ ...side, enforced: new Set<string>() });
  return new Map(coverage.map((item) => [item.name, item.uncovered]));
}

function ratchetErrors(ref: string, base: Side, head: Side): readonly string[] {
  const now = pendingRows(head);
  return [...pendingRows(base)].flatMap(([name, before]) => {
    const after = now.get(name);
    if (after === undefined) return [`${name}: rows file of the base is missing`];
    if (after.length <= before.length) return [];
    const risen = after.filter((id) => !before.includes(id)).join(', ');
    return [
      `${name}: pending spec rows rose from ${String(before.length)} to ${String(after.length)} since ${ref}; add a test titled [B-<id>] for: ${risen}`,
    ];
  });
}

interface Comparison {
  readonly errors: readonly string[];
  readonly closing: string;
}

function inRealTestFolder(packagesRoot: string, file: string): boolean {
  const [name = ''] = path.relative(packagesRoot, file).split(path.sep);
  return lstatSync(path.join(packagesRoot, name, TEST_FOLDER)).isDirectory();
}

function workingSide(options: Options, paths: Paths, found: Omit<Side, 'specIds'>): Side {
  const rowsDir = paths.resolve(options.rows);
  const packagesRoot = paths.resolve(options.packagesRoot);
  const rows = [...found.rowsByPackage].filter(([name]) =>
    lstatSync(path.join(rowsDir, `${name}${ROWS_SUFFIX}`)).isFile(),
  );
  const specs = discoverSpecFiles(packagesRoot)
    .filter((file) => inRealTestFolder(packagesRoot, file))
    .map((file) => [file, readFileSync(file, 'utf8')] as const);
  return { rowsByPackage: new Map(rows), allowed: found.allowed, specIds: titleIds(specs) };
}

type Ratchet = (head: Omit<Side, 'specIds'>) => Comparison;

function openRatchet(ref: string, options: Options, paths: Paths): Ratchet {
  const sha = mergeBase(paths.cwd, ref);
  const shown = git(paths.cwd, ['rev-parse', '--show-toplevel']).toString('utf8');
  const base: Base = { top: shown.replace(GIT_LINE_END, ''), sha };
  const tree: TreePaths = {
    rows: ratchetPath(base, paths, '--rows', options.rows),
    allow: ratchetPath(base, paths, '--allow', options.allow),
    packagesRoot: ratchetPath(base, paths, '--packages-root', options.packagesRoot),
  };
  return (head) => ({
    errors: ratchetErrors(ref, baseSide(base, tree), workingSide(options, paths, head)),
    closing: `ratchet: compared with ${ref} at ${sha.slice(0, SHOWN_HASH_LENGTH)}`,
  });
}

function report(
  coverage: readonly PackageCoverage[],
  errors: readonly string[],
  json: boolean,
): void {
  if (json) {
    console.log(
      JSON.stringify(errors.length > 0 ? { packages: coverage, errors } : { packages: coverage }),
    );
    return;
  }
  for (const item of coverage) {
    for (const line of formatPackage(item)) {
      console.log(line);
    }
  }
  for (const message of errors) {
    console.error(message);
  }
}

function run(options: Options, paths: Paths): number {
  const ratchet =
    options.base === undefined ? undefined : openRatchet(options.base, options, paths);
  const ledgerIds = new Set(
    parseRows(
      readFileSync(paths.resolve(options.ledger), 'utf8'),
      paths.display(options.ledger),
    ).map((row) => row.id),
  );
  const allowed = new Set(readList(paths.resolve(options.allow), 'rows', allowedId));
  const enforced = new Set(
    readList(paths.resolve(options.enforced), 'packages', (entry) =>
      typeof entry === 'string' ? entry : undefined,
    ),
  );
  const errors: string[] = [];
  for (const id of allowed) {
    if (!ledgerIds.has(id)) {
      errors.push(`unknown ledger id ${id} in allow-list`);
    }
  }
  const specIds = collectSpecIds(options, paths, ledgerIds, errors);
  const rowsByPackage = loadRowsByPackage(options, paths);
  const coverage = computeCoverage({ rowsByPackage, specIds, allowed, enforced });
  for (const item of coverage) {
    if (item.enforced && item.uncovered.length > 0) {
      errors.push(`${item.name}: ${String(item.uncovered.length)} uncovered spec rows`);
    }
  }
  return finish(options.json, coverage, errors, ratchet?.({ rowsByPackage, allowed }));
}

function finish(
  json: boolean,
  coverage: readonly PackageCoverage[],
  found: readonly string[],
  comparison: Comparison | undefined,
): number {
  const errors = [...found, ...(comparison?.errors ?? [])];
  report(coverage, errors, json);
  if (comparison !== undefined && errors.length === 0 && !json) {
    console.log(comparison.closing);
  }
  return errors.length > 0 ? 1 : 0;
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const options = parseArgs(args);
  if (typeof options === 'string') {
    console.error(options);
    return Promise.resolve(2);
  }
  const resolve = (target: string): string => path.resolve(cwd, target);
  const display = (target: string): string => path.relative(cwd, resolve(target));
  const settled = settleSync(() => run(options, { cwd, resolve, display }));
  if (settled.kind === 'ok') return Promise.resolve(settled.value);
  const thrown = settled.kind === 'defect' ? settled.defect : settled;
  console.error(thrown instanceof Error ? thrown.message : String(thrown));
  return Promise.resolve(2);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
