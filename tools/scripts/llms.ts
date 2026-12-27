import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { NamedError, panic, settleSync } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import ts from 'typescript';
import { docPagesOf, renderPageList } from './changed-lint-pages.ts';
import type { DocPage } from './doc-pages-model.ts';
import { publicEntries, readPublicApi } from './lint-api.ts';
import type { ApiEntry } from './lint-api.ts';
import { isTypeOnly } from './lint-api-symbols.ts';
import { errorMessage, isArray, isRecord, outcomeMessage } from '@better-effect/kernel/guards';

export const MANIFEST_FORMAT = 1;
export const MANIFEST_FILE = 'api-manifest.json';
export const LLMS_FILE = 'llms.txt';
export const NAME_TABLE_FILE = 'anti-hallucination-table.md';
export const DEFAULT_OUT_DIR = 'dist/llms';
export const MIGRATION_GUIDE = 'docs/agent-guide/llms-migration.txt';
export const LLMS_TITLE = 'better-effect';
export const LLMS_SUMMARY =
  'Typed errors, typed dependencies, structured concurrency and cancellation on native async/await.';
export const DEFAULT_NAME = /(^|_)DEFAULTS?(_|$)/;
const INTERNAL_PACKAGES: readonly string[] = ['@better-effect/kernel'];
export const WRITE_TRAPS: readonly string[] = ['set', 'defineProperty', 'deleteProperty'];
export const RELEASE_VERSION =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?$/;
export const USAGE = 'node tools/scripts/llms.ts [--out <dir>]';
export const EXIT_OK = 0;
export const EXIT_ERROR = 2;

export type ExportKind = 'class' | 'function' | 'constant' | 'interface' | 'type';

export interface ManifestExport {
  readonly name: string;
  readonly kind: ExportKind;
  readonly summary: string;
  readonly value?: string;
  readonly computed?: true;
}

export interface ManifestEntry {
  readonly subpath: string;
  readonly exports: readonly ManifestExport[];
}

export interface ManifestPackage {
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly entries: readonly ManifestEntry[];
}

export interface ApiManifest {
  readonly format: number;
  readonly release: string;
  readonly packages: readonly ManifestPackage[];
}

export class ManifestError extends NamedError('ManifestError')<{ readonly message: string }> {}

type DataValue =
  | null
  | boolean
  | number
  | string
  | readonly DataValue[]
  | { readonly [key: string]: DataValue };

const NOT_STATIC: unique symbol = Symbol('not static');
type Static = DataValue | typeof NOT_STATIC;

interface Context {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly active: Set<ts.Node>;
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

// oxlint-disable-next-line local/no-guard-copy -- narrows a data value to an object type
function isObjectValue(value: DataValue): value is Readonly<Record<string, DataValue>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isArrayValue(value: DataValue): value is readonly DataValue[] {
  return isArray(value);
}

function stripWrappers(node: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    return stripWrappers(node.expression);
  }
  return node;
}

function unaliased(context: Context, symbol: ts.Symbol | undefined): ts.Symbol | undefined {
  if (symbol === undefined) return undefined;
  return (symbol.flags & ts.SymbolFlags.Alias) === 0
    ? symbol
    : context.checker.getAliasedSymbol(symbol);
}

function resolvedSymbol(context: Context, node: ts.Node): ts.Symbol | undefined {
  return unaliased(context, context.checker.getSymbolAtLocation(node));
}

function isBuiltIn(context: Context, node: ts.Expression, name: string): boolean {
  if (!ts.isIdentifier(node) || node.text !== name) return false;
  const declarations = context.checker.getSymbolAtLocation(node)?.declarations ?? [];
  return (
    declarations.length > 0 &&
    declarations.every((declaration) =>
      context.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
    )
  );
}

function constInitializer(symbol: ts.Symbol | undefined): ts.VariableDeclaration | undefined {
  const declaration = symbol?.valueDeclaration;
  if (declaration === undefined || !ts.isVariableDeclaration(declaration)) return undefined;
  const isConst = (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0;
  return isConst && declaration.initializer !== undefined ? declaration : undefined;
}

function readLiteral(node: ts.Expression): Static {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  ) {
    return -Number(node.operand.text);
  }
  return NOT_STATIC;
}

function readElements(context: Context, elements: readonly ts.Expression[]): Static {
  const items: DataValue[] = [];
  for (const element of elements) {
    const spread = ts.isSpreadElement(element);
    const value = readStatic(context, spread ? element.expression : element);
    if (value === NOT_STATIC) return NOT_STATIC;
    if (!spread) items.push(value);
    else if (isArrayValue(value)) items.push(...value);
    else return NOT_STATIC;
  }
  return items;
}

function propertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text === '__proto__' ? undefined : name.text;
  }
  return undefined;
}

function readMember(context: Context, member: ts.ObjectLiteralElementLike): Static {
  if (ts.isPropertyAssignment(member)) return readStatic(context, member.initializer);
  if (!ts.isShorthandPropertyAssignment(member)) return NOT_STATIC;
  return readDeclaration(
    context,
    unaliased(context, context.checker.getShorthandAssignmentValueSymbol(member)),
  );
}

function readObject(context: Context, node: ts.ObjectLiteralExpression): Static {
  const entries: [string, DataValue][] = [];
  for (const member of node.properties) {
    const key = ts.isSpreadAssignment(member) ? undefined : propertyName(member.name);
    const value = key === undefined ? NOT_STATIC : readMember(context, member);
    if (key === undefined || value === NOT_STATIC) return NOT_STATIC;
    entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

function readDeclaration(context: Context, symbol: ts.Symbol | undefined): Static {
  const declaration = constInitializer(symbol);
  const initializer = declaration?.initializer;
  if (declaration === undefined || initializer === undefined) return NOT_STATIC;
  if (context.active.has(declaration)) return NOT_STATIC;
  context.active.add(declaration);
  try {
    return readStatic(context, initializer);
  } finally {
    context.active.delete(declaration);
  }
}

function readProperty(context: Context, node: ts.PropertyAccessExpression): Static {
  const owner = readStatic(context, node.expression);
  if (owner === NOT_STATIC || !isObjectValue(owner)) return NOT_STATIC;
  const found = Object.entries(owner).find(([key]) => key === node.name.text);
  return found === undefined ? NOT_STATIC : found[1];
}

function writesOnly(context: Context, handler: ts.Expression): boolean {
  const target = stripWrappers(handler);
  const resolved = ts.isIdentifier(target)
    ? constInitializer(resolvedSymbol(context, target))?.initializer
    : target;
  const literal = resolved === undefined ? undefined : stripWrappers(resolved);
  if (literal === undefined || !ts.isObjectLiteralExpression(literal)) return false;
  return literal.properties.every((member) => {
    if (ts.isSpreadAssignment(member)) return false;
    const key = propertyName(member.name);
    return key !== undefined && WRITE_TRAPS.includes(key);
  });
}

function readCall(context: Context, node: ts.CallExpression): Static {
  const callee = node.expression;
  const [argument, ...rest] = node.arguments;
  const frozen =
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'freeze' &&
    isBuiltIn(context, callee.expression, 'Object');
  return frozen && argument !== undefined && rest.length === 0
    ? readStatic(context, argument)
    : NOT_STATIC;
}

function readNew(context: Context, node: ts.NewExpression): Static {
  const [target, handler, ...rest] = node.arguments ?? [];
  const readThrough =
    isBuiltIn(context, node.expression, 'Proxy') &&
    target !== undefined &&
    handler !== undefined &&
    rest.length === 0 &&
    writesOnly(context, handler);
  return readThrough ? readStatic(context, target) : NOT_STATIC;
}

function readStatic(context: Context, expression: ts.Expression): Static {
  const node = stripWrappers(expression);
  if (ts.isArrayLiteralExpression(node)) return readElements(context, node.elements);
  if (ts.isObjectLiteralExpression(node)) return readObject(context, node);
  if (ts.isIdentifier(node)) return readDeclaration(context, resolvedSymbol(context, node));
  if (ts.isPropertyAccessExpression(node)) return readProperty(context, node);
  if (ts.isCallExpression(node)) return readCall(context, node);
  if (ts.isNewExpression(node)) return readNew(context, node);
  return readLiteral(node);
}

function constantValue(context: Context, symbol: ts.Symbol): string | undefined {
  const value = readDeclaration(context, symbol);
  return value === NOT_STATIC ? undefined : JSON.stringify(value);
}

function kindOf(symbol: ts.Symbol, typeOnly: boolean): ExportKind {
  const has = (flags: ts.SymbolFlags): boolean => (symbol.flags & flags) !== 0;
  if (!typeOnly && has(ts.SymbolFlags.Class)) return 'class';
  if (!typeOnly && has(ts.SymbolFlags.Function)) return 'function';
  if (!typeOnly && has(ts.SymbolFlags.Value)) return 'constant';
  return has(ts.SymbolFlags.Interface) ? 'interface' : 'type';
}

function summaryOf(context: Context, symbol: ts.Symbol): string {
  const text = ts.displayPartsToString(symbol.getDocumentationComment(context.checker)).trim();
  const [firstLine = ''] = text.split(/\r?\n/);
  const stop = firstLine.indexOf('. ');
  const sentence = stop === -1 ? firstLine : firstLine.slice(0, stop + 1);
  return sentence.replaceAll(/\s+/g, ' ').trim();
}

function exportOf(context: Context, exported: ts.Symbol): ManifestExport {
  const symbol =
    (exported.flags & ts.SymbolFlags.Alias) === 0
      ? exported
      : context.checker.getAliasedSymbol(exported);
  const kind = kindOf(symbol, isTypeOnly(context.checker, exported));
  const base = { name: exported.name, kind, summary: summaryOf(context, symbol) };
  if (kind !== 'constant') return base;
  const value = constantValue(context, symbol);
  return value === undefined ? { ...base, computed: true } : { ...base, value };
}

function entryOf(context: Context, entry: ApiEntry): ManifestEntry {
  const source = context.program.getSourceFile(entry.file);
  const moduleSymbol =
    source === undefined ? undefined : context.checker.getSymbolAtLocation(source);
  const exported =
    moduleSymbol === undefined ? [] : context.checker.getExportsOfModule(moduleSymbol);
  return {
    subpath: entry.subpath,
    exports: exported
      .map((symbol) => exportOf(context, symbol))
      .toSorted((left, right) => compareText(left.name, right.name)),
  };
}

function readPackageManifest(root: string, entry: ApiEntry): Readonly<Record<string, unknown>> {
  const packages = path.join(root, 'packages');
  const [folder = ''] = path.relative(packages, entry.file).split(path.sep);
  const parsed: unknown = JSON.parse(
    readFileSync(path.join(packages, folder, 'package.json'), 'utf8'),
  );
  return isRecord(parsed) ? parsed : {};
}

function versionOf(name: string, manifest: Readonly<Record<string, unknown>>): string {
  const version = manifest['version'];
  if (typeof version === 'string' && RELEASE_VERSION.test(version)) return version;
  const found = version === undefined ? 'none' : JSON.stringify(version);
  return panic(
    new ManifestError({
      message: `${name}: package.json has no valid release version (found ${found}); write MAJOR.MINOR.PATCH with an optional -prerelease, for example 0.1.0-alpha.3`,
    }),
  );
}

function releaseOf(packages: readonly ManifestPackage[]): string {
  const [first] = packages;
  const versions = new Set(packages.map((found) => found.version));
  if (first === undefined || versions.size === 1) return first?.version ?? '';
  const listed = packages.map((found) => `${found.name} ${found.version}`).join(', ');
  return panic(
    new ManifestError({
      message: `published packages have different versions: ${listed}; one release has one version (Q93.2)`,
    }),
  );
}

function packageOf(
  root: string,
  context: Context,
  name: string,
  entries: readonly ApiEntry[],
): ManifestPackage {
  const [first] = entries;
  const manifest = first === undefined ? {} : readPackageManifest(root, first);
  const description = manifest['description'];
  return {
    name,
    version: versionOf(name, manifest),
    description: typeof description === 'string' ? description : '',
    entries: entries
      .map((entry) => entryOf(context, entry))
      .toSorted((left, right) => compareText(left.subpath, right.subpath)),
  };
}

function apiFailure(result: Result<unknown, { readonly message: string }>): never {
  return panic(new ManifestError({ message: outcomeMessage(result) }));
}

export function buildManifest(root: string): ApiManifest {
  const found = publicEntries(root);
  if (found.kind !== 'ok') return apiFailure(found);
  const entries = found.value.filter((entry) => !INTERNAL_PACKAGES.includes(entry.packageName));
  if (entries.length === 0) {
    return panic(
      new ManifestError({
        message:
          'llms: no published package is left to list; the internal packages (@better-effect/kernel) are left out',
      }),
    );
  }
  const api = readPublicApi(root, entries);
  if (api.kind !== 'ok') return apiFailure(api);
  const { program } = api.value;
  const context: Context = { program, checker: program.getTypeChecker(), active: new Set() };
  const byPackage = Map.groupBy(entries, (entry) => entry.packageName);
  const packages = [...byPackage]
    .toSorted(([left], [right]) => compareText(left, right))
    .map(([name, owned]) => packageOf(root, context, name, owned));
  return { format: MANIFEST_FORMAT, release: releaseOf(packages), packages };
}

function importPath(name: string, subpath: string): string {
  return `${name}${subpath.slice(1)}`;
}

function exportLine(name: string, entry: ManifestEntry, item: ManifestExport): string {
  const origin = entry.subpath === '.' ? '' : `, from \`${importPath(name, entry.subpath)}\``;
  const summary = item.summary === '' ? '' : `: ${item.summary}`;
  return `- \`${item.name}\` (${item.kind}${origin})${summary}`;
}

function packageBlock(found: ManifestPackage): string {
  const head =
    found.description === '' ? `**${found.name}**` : `**${found.name}**: ${found.description}`;
  const lines = found.entries.flatMap((entry) =>
    entry.exports.map((item) => exportLine(found.name, entry, item)),
  );
  return lines.length === 0 ? head : `${head}\n\n${lines.join('\n')}`;
}

export function renderLlms(manifest: ApiManifest, pages: readonly DocPage[] = []): string {
  const blocks = [
    `# ${LLMS_TITLE}`,
    `> ${LLMS_SUMMARY} Release ${manifest.release}.`,
    `Every package is published under \`@better-effect/*\` and shares one version. \`${MANIFEST_FILE}\` next to this file lists every export as JSON, with the value of each constant.`,
    ...manifest.packages.map((found) => packageBlock(found)),
    ...(pages.length === 0 ? [] : [renderPageList(pages)]),
    `## Optional\n\n- [Migrating from Effect](${path.basename(MIGRATION_GUIDE)}): the upgrade and check commands, their exit codes and the migrate-from-effect rules`,
  ];
  return `${blocks.join('\n\n')}\n`;
}

function tableRows(manifest: ApiManifest): readonly string[] {
  return manifest.packages
    .flatMap((found) =>
      found.entries.flatMap((entry) =>
        entry.exports.map((item) => ({
          name: item.name,
          kind: item.kind,
          from: importPath(found.name, entry.subpath),
        })),
      ),
    )
    .toSorted((left, right) => compareText(left.from, right.from))
    .toSorted((left, right) => compareText(left.name, right.name))
    .map((row) => `| \`${row.name}\` | ${row.kind} | \`${row.from}\` |`);
}

export function renderNameTable(manifest: ApiManifest): string {
  const blocks = [
    '# Anti-hallucination table',
    `Every public name of release ${manifest.release}, generated from \`${MANIFEST_FILE}\`. A name that is not in this table is not an export of this release: do not import it.`,
    ['| Name | Kind | Import from |', '| --- | --- | --- |', ...tableRows(manifest)].join('\n'),
  ];
  return `${blocks.join('\n\n')}\n`;
}

function parseOut(args: readonly string[]): string | undefined {
  const [flag, value, ...rest] = args;
  if (flag === undefined) return undefined;
  if (flag !== '--out') {
    return panic(new ManifestError({ message: `llms: unknown argument ${flag}; usage: ${USAGE}` }));
  }
  if (value === undefined || rest.length > 0) {
    return panic(
      new ManifestError({ message: `llms: --out takes one directory; usage: ${USAGE}` }),
    );
  }
  return value;
}

function defaultNotes(manifest: ApiManifest): readonly string[] {
  return manifest.packages
    .flatMap((found) =>
      found.entries.flatMap((entry) =>
        entry.exports
          .filter((item) => item.computed === true && DEFAULT_NAME.test(item.name))
          .map((item) => `${found.name} ${item.name}`),
      ),
    )
    .toSorted(compareText)
    .map((named) => `note: ${named} has no static value; the manifest marks it computed`);
}

function readGuide(root: string): Buffer {
  const read = settleSync(() => readFileSync(path.join(root, MIGRATION_GUIDE)));
  return read.kind === 'ok'
    ? read.value
    : panic(new ManifestError({ message: `${MIGRATION_GUIDE} not found: llms.txt links to it` }));
}

function listedPages(root: string, manifest: ApiManifest): readonly DocPage[] {
  const folders = new Set(manifest.packages.map((found) => path.basename(found.name)));
  return docPagesOf(root).filter((page) => folders.has(page.folder));
}

function generate(args: readonly string[], root: string): void {
  const out = parseOut(args);
  const manifest = buildManifest(root);
  const guide = readGuide(root);
  const pages = listedPages(root, manifest);
  const folder = path.join(
    out === undefined ? path.join(root, DEFAULT_OUT_DIR) : path.resolve(out),
    manifest.release,
  );
  mkdirSync(folder, { recursive: true });
  const files: readonly (readonly [string, string | Buffer])[] = [
    [MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`],
    [LLMS_FILE, renderLlms(manifest, pages)],
    [NAME_TABLE_FILE, renderNameTable(manifest)],
    [path.basename(MIGRATION_GUIDE), guide],
  ];
  for (const [file, content] of files) {
    writeFileSync(path.join(folder, file), content);
    console.log(path.join(folder, file));
  }
  for (const note of defaultNotes(manifest)) console.log(note);
}

export function main(args: readonly string[], options?: { readonly root?: string }): number {
  const settled = settleSync(() => {
    generate(args, options?.root ?? process.cwd());
  });
  if (settled.kind === 'ok') return EXIT_OK;
  console.error(errorMessage(settled.defect));
  return EXIT_ERROR;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2));
}
