import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const RAW_PRIMITIVES: readonly string[] = [
  'throw',
  'try',
  'new Error',
  'new Promise',
  'new AbortController',
  'new Date',
  'Promise.*',
  '.then',
  '.catch',
  '.finally',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'setImmediate',
  'queueMicrotask',
  '.addEventListener',
  '.removeEventListener',
  'Date.*',
  'JSON.parse',
  'process.*',
  'AbortSignal.any',
  'AbortSignal.timeout',
  'let',
  'extends Error',
];

export const MODULE_DECLARATION = '(module)';
export const LEDGER_HEADING = '## Raw sites';
export const MEMBERS_HEADING = '## Members';
export const LEDGER_CELLS = 6;
export const MEMBER_CELLS = 3;

export interface RawSite {
  readonly file: string;
  readonly declaration: string;
  readonly primitive: string;
}

export interface RawGroup extends RawSite {
  readonly count: number;
}

export interface LedgerRow extends RawGroup {
  readonly reasons: readonly string[];
  readonly why: string;
}

export interface KernelSource {
  readonly file: string;
  readonly text: string;
}

const NEW_NAMES: readonly string[] = ['Error', 'Promise', 'AbortController', 'Date'];
const CHAIN_NAMES: readonly string[] = [
  'then',
  'catch',
  'finally',
  'addEventListener',
  'removeEventListener',
];
const TIMER_NAMES: readonly string[] = [
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'setImmediate',
  'queueMicrotask',
];
const ANY_MEMBER_OBJECTS: readonly string[] = ['Promise', 'Date', 'process'];
const ABORT_SIGNAL_MEMBERS: readonly string[] = ['any', 'timeout'];
const SRC_DIRECTORY = new URL('../../src/', import.meta.url);

function identifierName(node: ts.Node): string | undefined {
  return ts.isIdentifier(node) ? node.text : undefined;
}

function newPrimitive(node: ts.NewExpression): string | undefined {
  const name = identifierName(node.expression);
  return name !== undefined && NEW_NAMES.includes(name) ? `new ${name}` : undefined;
}

function memberPrimitive(node: ts.PropertyAccessExpression): string | undefined {
  const owner = identifierName(node.expression);
  const member = node.name.text;
  if (owner === undefined) return undefined;
  if (ANY_MEMBER_OBJECTS.includes(owner)) return `${owner}.${member}`;
  if (owner === 'JSON' && member === 'parse') return 'JSON.parse';
  if (owner === 'AbortSignal' && ABORT_SIGNAL_MEMBERS.includes(member)) return `${owner}.${member}`;
  return undefined;
}

function callPrimitive(node: ts.CallExpression): string | undefined {
  const callee = node.expression;
  if (ts.isPropertyAccessExpression(callee)) {
    return CHAIN_NAMES.includes(callee.name.text) ? `.${callee.name.text}` : undefined;
  }
  const name = identifierName(callee);
  return name !== undefined && TIMER_NAMES.includes(name) ? name : undefined;
}

function extendsError(node: ts.HeritageClause): boolean {
  return (
    node.token === ts.SyntaxKind.ExtendsKeyword &&
    ts.isClassLike(node.parent) &&
    node.types.some((type) => identifierName(type.expression) === 'Error')
  );
}

function isModuleLet(node: ts.VariableStatement): boolean {
  return ts.isSourceFile(node.parent) && (node.declarationList.flags & ts.NodeFlags.Let) !== 0;
}

function primitiveOf(node: ts.Node): string | undefined {
  if (ts.isThrowStatement(node)) return 'throw';
  if (ts.isTryStatement(node)) return 'try';
  if (ts.isNewExpression(node)) return newPrimitive(node);
  if (ts.isCallExpression(node)) return callPrimitive(node);
  if (ts.isPropertyAccessExpression(node)) return memberPrimitive(node);
  if (ts.isHeritageClause(node)) return extendsError(node) ? 'extends Error' : undefined;
  if (ts.isVariableStatement(node)) return isModuleLet(node) ? 'let' : undefined;
  return undefined;
}

function declarationOf(statement: ts.Statement): string {
  if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
    return statement.name.text;
  }
  if (ts.isVariableStatement(statement)) {
    const [first] = statement.declarationList.declarations;
    return first === undefined
      ? MODULE_DECLARATION
      : (identifierName(first.name) ?? MODULE_DECLARATION);
  }
  return MODULE_DECLARATION;
}

function sitesInStatement(file: string, statement: ts.Statement): readonly RawSite[] {
  const declaration = declarationOf(statement);
  const sites: RawSite[] = [];
  const visit = (node: ts.Node): void => {
    const primitive = primitiveOf(node);
    if (primitive !== undefined) sites.push({ file, declaration, primitive });
    ts.forEachChild(node, visit);
  };
  visit(statement);
  return sites;
}

export function rawSitesOf(file: string, text: string): readonly RawSite[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  return source.statements.flatMap((statement) => sitesInStatement(file, statement));
}

export function groupKey(group: RawSite): string {
  return `${group.file}|${group.declaration}|${group.primitive}`;
}

export function groupSites(sites: readonly RawSite[]): readonly RawGroup[] {
  const counts = new Map<string, RawGroup>();
  for (const site of sites) {
    const key = groupKey(site);
    const known = counts.get(key);
    counts.set(key, { ...site, count: (known?.count ?? 0) + 1 });
  }
  return [...counts.values()].toSorted((left, right) =>
    groupKey(left).localeCompare(groupKey(right)),
  );
}

function cellsOf(line: string): readonly string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim().replaceAll('`', ''));
}

function isSeparator(cells: readonly string[]): boolean {
  return cells.every((cell) => /^:?-+:?$/.test(cell));
}

function tableRows(readme: string, heading: string): readonly (readonly string[])[] {
  const lines = readme.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const section = end < 0 ? rest : rest.slice(0, end);
  const rows = section.filter((line) => line.trim().startsWith('|')).map(cellsOf);
  return rows.slice(1).filter((cells) => !isSeparator(cells));
}

function ledgerRowOf(cells: readonly string[]): LedgerRow | undefined {
  const [file, declaration, primitive, count, reason, why] = cells;
  if (cells.length !== LEDGER_CELLS || !/^\d+$/.test(count ?? '')) return undefined;
  return {
    file: file ?? '',
    declaration: declaration ?? '',
    primitive: primitive ?? '',
    count: Number(count),
    reasons: (reason ?? '')
      .split(',')
      .map((letter) => letter.trim())
      .filter((letter) => letter.length > 0),
    why: why ?? '',
  };
}

export function ledgerRowsOf(readme: string): readonly LedgerRow[] {
  return tableRows(readme, LEDGER_HEADING).flatMap((cells) => ledgerRowOf(cells) ?? []);
}

export function memberLettersOf(readme: string): ReadonlyMap<string, readonly string[]> {
  const letters = new Map<string, readonly string[]>();
  for (const [file, , reason] of tableRows(readme, MEMBERS_HEADING).filter(
    (cells) => cells.length === MEMBER_CELLS,
  )) {
    if (file === undefined) continue;
    letters.set(
      file,
      (reason ?? '').split(',').map((letter) => letter.trim()),
    );
  }
  return letters;
}

function listTypeScript(directory: URL, prefix: string): readonly string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relative = `${prefix}${entry.name}`;
    if (entry.isDirectory())
      return listTypeScript(new URL(`${entry.name}/`, directory), `${relative}/`);
    return entry.name.endsWith('.ts') ? [relative] : [];
  });
}

export function kernelSources(): readonly KernelSource[] {
  return listTypeScript(SRC_DIRECTORY, 'src/')
    .toSorted()
    .map((file) => ({
      file,
      text: readFileSync(fileURLToPath(new URL(file.slice('src/'.length), SRC_DIRECTORY)), 'utf8'),
    }));
}
