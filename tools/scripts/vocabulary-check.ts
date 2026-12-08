import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import ts from 'typescript';
import { NamedError } from '@better-effect/core';

export type ScopeKind = 'export' | 'class' | 'member' | 'param' | 'literal' | 'subpath';

export interface Scope {
  readonly kind: ScopeKind;
  readonly of?: readonly string[];
  readonly except?: readonly string[];
  readonly package?: readonly string[];
}

export interface VocabularyEntry {
  readonly meaning: string;
  readonly name: string;
  readonly banned: readonly string[];
  readonly bannedPattern?: RegExp;
  readonly allowed?: readonly string[];
  readonly context: string;
  readonly where: readonly Scope[];
  readonly decision: readonly string[];
}

export interface Vocabulary {
  readonly g4Table: 'pending' | 'active';
  readonly decisions: Readonly<Record<string, string>>;
  readonly entries: readonly VocabularyEntry[];
}

export interface Occurrence {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly kind: ScopeKind;
  readonly name: string;
  readonly owner?: string;
  readonly packages: readonly string[];
}

export interface Finding {
  readonly file: string;
  readonly line: number;
  readonly kind: ScopeKind;
  readonly name: string;
  readonly chosen: string;
  readonly decision: readonly string[];
}

export interface AllowEntry {
  readonly path: string;
  readonly names: readonly string[];
  readonly reason: string;
  readonly expires: string;
}

export const VOCABULARY_FILE = 'tools/scripts/vocabulary.json';

export const ALLOW_FILE = 'tools/scripts/vocabulary-allow.json';

export const TABLE_FILE = 'docs/naming/vocabulary-table.md';

export const G4_FILE = 'docs/architecture/arc42/G4-glossary.md';

export const G4_HEADING = '### Vocabulary table';

export const SPEC_FOLDER = 'docs/specs/api-sources';

export const SOURCE_CONDITION = '@better-effect/source';

export const PACKAGE_PREFIX = '@better-effect/';

export const CODE_FENCES: readonly string[] = [
  'ts',
  'typescript',
  'tsx',
  'js',
  'javascript',
  'jsx',
];

export const DEFAULT_WHERE: readonly Scope[] = [
  { kind: 'export' },
  { kind: 'class' },
  { kind: 'member' },
  { kind: 'param' },
];

export const EXCLUDED_DOCS: readonly string[] = ['docs/naming-audit/**'];

export const DECISION_ID: RegExp = /^(DL-\d+|Q\d+[a-z]?)$/u;

export const SCOPE_KINDS: readonly ScopeKind[] = [
  'export',
  'class',
  'member',
  'param',
  'literal',
  'subpath',
];

export const REVIEW_ONLY = 'review only';

export const G4_SETTINGS: readonly string[] = ['pending', 'active'];

export const G4_ISSUE = '#829';

export const SURFACE_SOURCE: RegExp = /^packages\/[^/]+\/src\//u;

const ALLOW_DATE: RegExp = /^(\d{4})-(\d{2})-(\d{2})$/u;
const GLOB_SPECIALS: RegExp = /[.+?^${}()|[\]\\]/gu;
const G4_SECTION_END: RegExp = /^ {0,3}#{1,3}(?:\s|$)/u;
const HEADING_INDENT: RegExp = /^ {0,3}(?=#)/u;
const TABLE_ROW: RegExp = /^ {0,3}\|/u;
const FENCE_OPEN: RegExp = /^([ \t]*)(`{3,}|~{3,})\s*([\w-]*)/u;
const FENCE_CLOSE: RegExp = /^([ \t]*)(`{3,}|~{3,})\s*$/u;
const LIST_ITEM: RegExp = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)\S/u;
const SETEXT_UNDERLINE: RegExp = /^ {0,3}(?:=+|-+)\s*$/u;
const BLOCK_START: RegExp = /^ {0,3}(?:>|\||#|[-+*]\s|\d{1,9}[.)]\s)/u;
const COMMENT_OPEN = '<!--';
const COMMENT_CLOSE = '-->';
const EMPTY_COMMENT = '<!---->';
const THEMATIC_BREAK: RegExp = /^ {0,3}([-*_])(?:[ \t]*\1){2,}\s*$/u;
const ATX_HEADING: RegExp = /^ {0,3}#{1,6}(?:\s|$)/u;
type BlockState = 'none' | 'plain' | 'other';
const MAX_FENCE_INDENT = 3;
const TAB_WIDTH = 4;
const LLMS_FILE: RegExp = /(^|\/)llms[^/]*\.txt$/u;
const DOC_FILE: RegExp = /^docs\/.*\.md$/u;
const GLOB_CHARACTERS: RegExp = /[*?[{]/u;
const QUOTED: RegExp = /^(['"])(.*)\1$/u;

export class VocabularyError extends NamedError('VocabularyError')<{
  readonly message: string;
}> {}

type Json = Readonly<Record<string, unknown>>;

function fail(message: string): never {
  throw new VocabularyError({ message });
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isScopeKind(value: unknown): value is ScopeKind {
  return SCOPE_KINDS.some((kind) => kind === value);
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    return fail(`${what} is not valid JSON: ${error instanceof Error ? error.message : ''}`);
  }
}

function requireText(source: Json, key: string, at: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.trim() === '') {
    return fail(`${at}: "${key}" must be a non-empty string`);
  }
  return value;
}

function optionalList(source: Json, key: string, at: string): readonly string[] | undefined {
  const value = source[key];
  if (value === undefined) return undefined;
  if (!isStringList(value)) return fail(`${at}: "${key}" must be a list of strings`);
  return value;
}

function parseScope(raw: unknown, at: string): Scope {
  if (!isRecord(raw)) return fail(`${at} must be an object`);
  const { kind } = raw;
  if (!isScopeKind(kind)) {
    return fail(`${at}: kind ${JSON.stringify(kind)} is not one of ${SCOPE_KINDS.join(', ')}`);
  }
  const of = optionalList(raw, 'of', at);
  const except = optionalList(raw, 'except', at);
  const packages = optionalList(raw, 'package', at);
  return {
    kind,
    ...(of === undefined ? {} : { of }),
    ...(except === undefined ? {} : { except }),
    ...(packages === undefined ? {} : { package: packages }),
  };
}

function parseWhere(raw: unknown, at: string): readonly Scope[] {
  if (raw === undefined) return DEFAULT_WHERE;
  if (!Array.isArray(raw)) return fail(`${at}: "where" must be a list of places`);
  return raw.map((item: unknown, index) => parseScope(item, `${at}: where[${String(index)}]`));
}

function parseDecision(text: string, at: string): readonly string[] {
  return text.split(',').map((part) => {
    const id = part.trim();
    if (!DECISION_ID.test(id)) {
      return fail(`${at}: decision id "${id}" is not DL-<n> or Q<n> with an optional letter`);
    }
    return id;
  });
}

function parsePattern(source: Json, at: string): RegExp | undefined {
  const text = source['bannedPattern'];
  if (text === undefined) return undefined;
  if (typeof text !== 'string') return fail(`${at}: "bannedPattern" must be a string`);
  try {
    return new RegExp(text, 'u');
  } catch (error) {
    return fail(
      `${at}: "bannedPattern" is not a valid regular expression: ${error instanceof Error ? error.message : text}`,
    );
  }
}

function parseBanned(source: Json, at: string): readonly string[] {
  const banned = source['banned'];
  if (!isStringList(banned)) return fail(`${at}: "banned" must be a list of strings`);
  return banned;
}

function unquoted(name: string): { readonly text: string; readonly quoted: boolean } {
  const match = QUOTED.exec(name);
  return match === null ? { text: name, quoted: false } : { text: match[2] ?? name, quoted: true };
}

function kindsThatCanMatch(name: string): readonly ScopeKind[] {
  if (unquoted(name).quoted) return ['literal'];
  if (name.includes('/')) return ['subpath'];
  return SCOPE_KINDS.filter((kind) => kind !== 'subpath');
}

function checkReachable(entry: VocabularyEntry, index: number): void {
  if (entry.where.length === 0) return;
  for (const name of entry.banned) {
    const kinds = kindsThatCanMatch(name);
    if (!entry.where.some((scope) => kinds.includes(scope.kind))) {
      fail(
        `banned name ${name} in entry ${String(index)} can match no scope: add a place of kind ${kinds.join(' or ')}`,
      );
    }
  }
}

function parseEntry(raw: unknown, index: number): VocabularyEntry {
  const at = `entry ${String(index)}`;
  if (!isRecord(raw)) return fail(`${at} must be an object`);
  const allowed = optionalList(raw, 'allowed', at);
  const pattern = parsePattern(raw, at);
  const entry: VocabularyEntry = {
    meaning: requireText(raw, 'meaning', at),
    name: requireText(raw, 'name', at),
    banned: parseBanned(raw, at),
    ...(pattern === undefined ? {} : { bannedPattern: pattern }),
    ...(allowed === undefined ? {} : { allowed }),
    context: requireText(raw, 'context', at),
    where: parseWhere(raw['where'], at),
    decision: parseDecision(requireText(raw, 'decision', at), at),
  };
  checkReachable(entry, index);
  return entry;
}

function parseDecisions(raw: unknown): Readonly<Record<string, string>> {
  if (!isRecord(raw)) return fail('"decisions" must be an object of id to summary');
  for (const [id, summary] of Object.entries(raw)) {
    if (!DECISION_ID.test(id) || typeof summary !== 'string') {
      fail(`"decisions": ${id} must be a DL-<n> or Q<n> id with a one-line summary`);
    }
  }
  return Object.fromEntries(
    Object.entries(raw).filter((pair): pair is [string, string] => typeof pair[1] === 'string'),
  );
}

function checkMeanings(entries: readonly VocabularyEntry[]): void {
  const first = new Map<string, number>();
  entries.forEach((entry, index) => {
    const key = entry.meaning.trim().toLowerCase();
    const earlier = first.get(key);
    if (earlier !== undefined) {
      fail(`duplicate meaning "${key}" at entries ${String(earlier)} and ${String(index)}`);
    }
    first.set(key, index);
  });
}

function checkDecisions(
  entries: readonly VocabularyEntry[],
  decisions: Readonly<Record<string, string>>,
): void {
  entries.forEach((entry, index) => {
    for (const id of entry.decision) {
      if (!(id in decisions)) fail(`unknown decision id ${id} in entry ${String(index)}`);
    }
  });
  const cited = new Set(entries.flatMap((entry) => entry.decision));
  for (const id of Object.keys(decisions)) {
    if (!cited.has(id)) fail(`unused decision id ${id}: remove it or cite it in an entry`);
  }
}

export function parseVocabulary(text: string): Vocabulary {
  const raw = parseJson(text, VOCABULARY_FILE);
  if (!isRecord(raw)) return fail(`${VOCABULARY_FILE} must hold an object`);
  if (raw['version'] !== 1) return fail('unsupported version: the vocabulary file is version 1');
  const g4Table = raw['g4Table'];
  if (g4Table !== 'pending' && g4Table !== 'active') {
    return fail('"g4Table" must be "pending" or "active"');
  }
  const rawEntries = raw['entries'];
  if (!Array.isArray(rawEntries)) return fail('"entries" must be a list');
  const entries = rawEntries.map((item: unknown, index) => parseEntry(item, index));
  const decisions = parseDecisions(raw['decisions']);
  checkMeanings(entries);
  checkDecisions(entries, decisions);
  return { g4Table, decisions, entries };
}

function isRealDate(text: string): boolean {
  const match = ALLOW_DATE.exec(text);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function parseAllowEntry(raw: unknown, index: number): AllowEntry {
  const at = `allow entry ${String(index)}`;
  if (!isRecord(raw)) return fail(`${at} must be an object`);
  const entryPath = requireText(raw, 'path', at);
  const names = isStringList(raw['names']) ? raw['names'] : undefined;
  const expires = requireText(raw, 'expires', at);
  if (GLOB_CHARACTERS.test(entryPath)) {
    fail(`${at}: "path" must be one exact file, not a pattern: ${entryPath}`);
  }
  if (names === undefined || names.length === 0 || names.some((name) => name.includes('*'))) {
    fail(`${at}: "names" must be a non-empty list of exact names without "*"`);
  }
  if (!isRealDate(expires)) fail(`${at}: "expires" must be a real UTC date written YYYY-MM-DD`);
  return {
    path: entryPath,
    names,
    reason: requireText(raw, 'reason', at),
    expires,
  };
}

export function parseAllow(text: string): readonly AllowEntry[] {
  const raw = parseJson(text, ALLOW_FILE);
  if (!Array.isArray(raw)) return fail(`${ALLOW_FILE} must hold a list`);
  return raw.map((item: unknown, index) => parseAllowEntry(item, index));
}

function globRegExp(glob: string): RegExp {
  return new RegExp(`^${glob.replace(GLOB_SPECIALS, '\\$&').replaceAll('*', '.*')}$`, 'u');
}

function matchesGlob(globs: readonly string[], text: string): boolean {
  return globs.some((glob) => globRegExp(glob).test(text));
}

function ownerAccepted(scope: Scope, owner: string | undefined): boolean {
  if (scope.of !== undefined && (owner === undefined || !matchesGlob(scope.of, owner)))
    return false;
  return !(scope.except !== undefined && owner !== undefined && matchesGlob(scope.except, owner));
}

function scopeAccepts(scope: Scope, occurrence: Occurrence): boolean {
  if (scope.kind !== occurrence.kind || !ownerAccepted(scope, occurrence.owner)) return false;
  const wanted = scope.package;
  return wanted === undefined || occurrence.packages.some((name) => wanted.includes(name));
}

function nameBanned(entry: VocabularyEntry, occurrence: Occurrence): boolean {
  const { name, kind } = occurrence;
  if (entry.allowed?.includes(name) === true) return false;
  const listed = entry.banned.some((banned) => {
    const parts = unquoted(banned);
    return parts.text === name && (!parts.quoted || kind === 'literal');
  });
  return listed || entry.bannedPattern?.test(name) === true;
}

function comparePlace(left: Finding, right: Finding): number {
  if (left.file !== right.file) return left.file < right.file ? -1 : 1;
  if (left.line !== right.line) return left.line - right.line;
  if (left.name === right.name) return 0;
  return left.name < right.name ? -1 : 1;
}

export function findBanned(
  vocabulary: Vocabulary,
  occurrences: readonly Occurrence[],
): readonly Finding[] {
  const found = new Map<string, Finding>();
  vocabulary.entries.forEach((entry, index) => {
    for (const occurrence of occurrences) {
      const key = `${String(index)}|${occurrence.file}|${String(occurrence.line)}|${String(occurrence.column)}|${occurrence.name}`;
      const matches =
        !found.has(key) &&
        nameBanned(entry, occurrence) &&
        entry.where.some((scope) => scopeAccepts(scope, occurrence));
      if (matches) {
        found.set(key, {
          file: occurrence.file,
          line: occurrence.line,
          kind: occurrence.kind,
          name: occurrence.name,
          chosen: entry.name,
          decision: entry.decision,
        });
      }
    }
  });
  return [...found.values()].toSorted(comparePlace);
}

function isLive(entry: AllowEntry, today: string): boolean {
  return entry.expires >= today;
}

export function applyAllow(
  findings: readonly Finding[],
  allow: readonly AllowEntry[],
  today: string,
): { readonly reported: readonly Finding[]; readonly tolerated: readonly Finding[] } {
  const live = allow.filter((entry) => isLive(entry, today));
  const isTolerated = (finding: Finding): boolean =>
    live.some((entry) => entry.path === finding.file && entry.names.includes(finding.name));
  return {
    reported: findings.filter((finding) => !isTolerated(finding)),
    tolerated: findings.filter(isTolerated),
  };
}

export function formatFinding(finding: Finding): string {
  const { file, line, name, chosen, decision } = finding;
  return `${file}:${String(line)}: vocabulary ${name}: use ${chosen} (${decision.join(', ')})`;
}

const TABLE_COLUMNS: readonly string[] = ['Meaning', 'Name', 'Banned', 'Where', 'Decision'];

function cell(text: string): string {
  return text.replaceAll('|', '\\|');
}

function describeScope(scope: Scope): string {
  const parts = [
    scope.kind,
    ...(scope.of === undefined ? [] : [`of ${scope.of.join(', ')}`]),
    ...(scope.except === undefined ? [] : [`except ${scope.except.join(', ')}`]),
    ...(scope.package === undefined ? [] : [`in ${scope.package.join(', ')}`]),
  ];
  return parts.join(' ');
}

function describeBanned(entry: VocabularyEntry): string {
  const parts = [
    ...entry.banned,
    ...(entry.bannedPattern === undefined ? [] : [`\`/${entry.bannedPattern.source}/\``]),
  ];
  return parts.length === 0 ? 'none' : parts.join(', ');
}

function tableCells(entry: VocabularyEntry): readonly string[] {
  const where = entry.where.length === 0 ? REVIEW_ONLY : entry.where.map(describeScope).join('; ');
  const cells = [
    entry.meaning,
    entry.name,
    describeBanned(entry),
    where,
    entry.decision.join(', '),
  ];
  return cells.map(cell);
}

function alignedTable(header: readonly string[], body: readonly (readonly string[])[]): string[] {
  const widths = header.map((title, column) =>
    Math.max(title.length, ...body.map((cells) => cells[column]?.length ?? 0)),
  );
  const row = (cells: readonly string[]): string =>
    `| ${cells.map((value, column) => value.padEnd(widths[column] ?? 0)).join(' | ')} |`;
  return [row(header), row(widths.map((width) => '-'.repeat(width))), ...body.map(row)];
}

export function renderTable(vocabulary: Vocabulary): string {
  return [
    `<!-- generated by node tools/scripts/vocabulary-check.ts --write from ${VOCABULARY_FILE}: do not edit -->`,
    '',
    ...alignedTable(TABLE_COLUMNS, vocabulary.entries.map(tableCells)),
    '',
  ].join('\n');
}

function normalisedRows(lines: readonly string[]): readonly string[] {
  return lines
    .filter((line) => line.trimStart().startsWith('|'))
    .map((line) =>
      line
        .trim()
        .split(/(?<!\\)\|/u)
        .slice(1, -1)
        .map((part) => part.trim())
        .join(' | '),
    );
}

function leadingColumns(line: string): number {
  return columnAfter(/^[ \t]*/u.exec(line)?.[0] ?? '');
}

function endsBlock(state: BlockState, line: string): boolean {
  if (ATX_HEADING.test(line) || THEMATIC_BREAK.test(line)) return true;
  return state === 'plain' && SETEXT_UNDERLINE.test(line);
}

function nextBlockState(state: BlockState, line: string, indent: number): BlockState {
  if (opensComment(line, indent)) return 'none';
  if (state === 'none' && indent >= TAB_WIDTH) return 'none';
  if (endsBlock(state, line)) return 'none';
  if (BLOCK_START.test(line)) return 'other';
  return state === 'none' ? 'plain' : state;
}

function plainParagraphLines(
  lines: readonly string[],
  containers: readonly number[],
): readonly boolean[] {
  let state: BlockState = 'none';
  return lines.map((line, at) => {
    state =
      line.trim() === ''
        ? 'none'
        : nextBlockState(state, line, leadingColumns(line) - (containers[at] ?? 0));
    return state === 'plain';
  });
}

function endsSection(
  lines: readonly string[],
  plain: readonly boolean[],
  containers: readonly number[],
  index: number,
): boolean {
  if (G4_SECTION_END.test(lines[index] ?? '')) return true;
  return (
    plain[index] === true &&
    SETEXT_UNDERLINE.test(lines[index + 1] ?? '') &&
    containers[index] === containers[index + 1]
  );
}

function sectionUnder(text: string, heading: string): readonly string[] | undefined {
  const lines = proseLines(text);
  const start = lines.findIndex((line) => line.replace(HEADING_INDENT, '').trimEnd() === heading);
  if (start < 0) return undefined;
  const rest = lines.slice(start + 1);
  const containers = scanLines(rest, true).map((step) => step.container);
  const plain = plainParagraphLines(rest, containers);
  const end = rest.findIndex((_line, index) => endsSection(rest, plain, containers, index));
  return end < 0 ? rest : rest.slice(0, end);
}

function firstTableUnder(text: string): readonly string[] | undefined {
  const section = sectionUnder(text, G4_HEADING);
  if (section === undefined) return undefined;
  const first = section.findIndex((line) => TABLE_ROW.test(line));
  if (first < 0) return [];
  const table = section.slice(first);
  const end = table.findIndex((line) => !TABLE_ROW.test(line));
  return end < 0 ? table : table.slice(0, end);
}

export function checkG4(g4Text: string, table: string): 'same' | 'differs' | 'absent' {
  const found = firstTableUnder(g4Text);
  if (found === undefined) return 'absent';
  const same = normalisedRows(found).join('\n') === normalisedRows(table.split('\n')).join('\n');
  return same ? 'same' : 'differs';
}

interface Declared {
  readonly at: ts.Node;
  readonly kind: ScopeKind;
  readonly name: string;
  readonly owner: string | undefined;
}

function textOf(name: ts.Node | undefined): string | undefined {
  if (name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name))) return name.text;
  return undefined;
}

function isHidden(node: ts.Declaration): boolean {
  const flags = ts.getCombinedModifierFlags(node);
  return (flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0;
}

function declaredNameOf(node: ts.Node): ts.Node | undefined {
  if (ts.isClassLike(node) || ts.isFunctionDeclaration(node)) return node.name;
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return node.name;
  return ts.isVariableDeclaration(node) ? node.name : undefined;
}

function ownerNameOf(node: ts.Node): string | undefined {
  if (ts.isSourceFile(node)) return undefined;
  return textOf(declaredNameOf(node.parent)) ?? ownerNameOf(node.parent);
}

function isMember(node: ts.Node): node is ts.ClassElement | ts.TypeElement {
  return (
    ts.isPropertySignature(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

function namedErrorTag(node: ts.Node): ts.StringLiteral | undefined {
  if (!ts.isCallExpression(node) || !ts.isExpressionWithTypeArguments(node.parent))
    return undefined;
  const callee = node.expression;
  const called = ts.isIdentifier(callee)
    ? callee.text
    : ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : '';
  const [tag] = node.arguments;
  return called === 'NamedError' && tag !== undefined && ts.isStringLiteral(tag) ? tag : undefined;
}

function memberOf(node: ts.ClassElement | ts.TypeElement): Declared | undefined {
  const name = textOf(node.name);
  if (name === undefined || isHidden(node)) return undefined;
  const written = ts.isObjectLiteralExpression(node.parent);
  return {
    at: node.name ?? node,
    kind: 'member',
    name,
    owner: written ? undefined : ownerNameOf(node),
  };
}

function keyOf(node: ts.ObjectLiteralElementLike): Declared | undefined {
  const name = textOf(node.name);
  return name === undefined
    ? undefined
    : { at: node.name ?? node, kind: 'member', name, owner: undefined };
}

function declaredBy(node: ts.Node): Declared | undefined {
  if (ts.isObjectLiteralExpression(node.parent) && ts.isObjectLiteralElementLike(node)) {
    return keyOf(node);
  }
  if (isMember(node)) return memberOf(node);
  if (ts.isParameter(node) && ts.isIdentifier(node.name)) {
    return { at: node.name, kind: 'param', name: node.name.text, owner: ownerNameOf(node) };
  }
  if (
    ts.isLiteralTypeNode(node) &&
    ts.isStringLiteral(node.literal) &&
    !ts.isImportTypeNode(node.parent)
  ) {
    return { at: node.literal, kind: 'literal', name: node.literal.text, owner: ownerNameOf(node) };
  }
  const tag = namedErrorTag(node);
  return tag === undefined
    ? undefined
    : { at: tag, kind: 'literal', name: tag.text, owner: ownerNameOf(node) };
}

function declarationNames(node: ts.Declaration): readonly Declared[] {
  const name = ts.getNameOfDeclaration(node);
  const text = textOf(name);
  if (text === undefined || name === undefined) return [];
  const root: Declared = { at: name, kind: 'export', name: text, owner: undefined };
  return ts.isClassDeclaration(node) ? [root, { ...root, kind: 'class' }] : [root];
}

function statementNames(statement: ts.Statement): readonly Declared[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(declarationNames);
  }
  const isDeclaration =
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isFunctionDeclaration(statement) ||
    ts.isEnumDeclaration(statement);
  return isDeclaration ? declarationNames(statement) : [];
}

function toOccurrence(
  declared: Declared,
  root: string,
  packages: readonly string[],
  lineOffset = 0,
  file?: string,
): Occurrence {
  const source = declared.at.getSourceFile();
  const { line, character } = source.getLineAndCharacterOfPosition(declared.at.getStart(source));
  return {
    file: file ?? path.relative(root, source.fileName).split(path.sep).join('/'),
    line: line + 1 + lineOffset,
    column: character + 1,
    kind: declared.kind,
    name: declared.name,
    ...(declared.owner === undefined ? {} : { owner: declared.owner }),
    packages,
  };
}

interface Reader {
  readonly root: string;
  readonly checker: ts.TypeChecker;
  readonly inScope: (file: string) => boolean;
  readonly visited: Set<ts.Node>;
  readonly found: Map<string, Occurrence>;
  readonly packages: readonly string[];
}

function identityOf(occurrence: Occurrence): string {
  const { file, line, column, kind, owner, name } = occurrence;
  return [file, line, column, kind, owner ?? '', name].join('|');
}

function record(reader: Reader, declared: Declared): void {
  const occurrence = toOccurrence(declared, reader.root, reader.packages);
  reader.found.set(identityOf(occurrence), occurrence);
}

function relativeFile(reader: Reader, node: ts.Node): string {
  return path.relative(reader.root, node.getSourceFile().fileName).split(path.sep).join('/');
}

function referenceTarget(node: ts.Node): ts.Node | undefined {
  if (ts.isTypeReferenceNode(node)) return node.typeName;
  if (ts.isExpressionWithTypeArguments(node)) return node.expression;
  if (ts.isTypeQueryNode(node)) return node.exprName;
  return ts.isImportTypeNode(node) ? node.qualifier : undefined;
}

function referenceName(node: ts.Node): ts.Node | undefined {
  const target = referenceTarget(node);
  if (target === undefined) return undefined;
  if (ts.isQualifiedName(target)) return target.right;
  return ts.isPropertyAccessExpression(target) ? target.name : target;
}

function isReachable(node: ts.Node): boolean {
  return (
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isVariableDeclaration(node)
  );
}

function targetsOf(reader: Reader, node: ts.Node): readonly ts.Node[] {
  const name = referenceName(node);
  const symbol = name === undefined ? undefined : reader.checker.getSymbolAtLocation(name);
  if (symbol === undefined) return [];
  const resolved =
    (symbol.flags & ts.SymbolFlags.Alias) === 0 ? symbol : reader.checker.getAliasedSymbol(symbol);
  return (resolved.declarations ?? []).filter(
    (declaration) => isReachable(declaration) && reader.inScope(relativeFile(reader, declaration)),
  );
}

function isSkipped(child: ts.Node): boolean {
  const { parent } = child;
  if (ts.isBlock(child) && ts.isFunctionLike(parent)) return true;
  if (ts.isFunctionLike(parent) && 'body' in parent && parent.body === child) return true;
  const holder = ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent);
  const initialiser = holder && parent.initializer === child;
  return initialiser && !(ts.isArrowFunction(child) || ts.isFunctionExpression(child));
}

function scan(reader: Reader, node: ts.Node): void {
  const declared = declaredBy(node);
  if (declared !== undefined) record(reader, declared);
  for (const target of targetsOf(reader, node)) reach(reader, target);
  ts.forEachChild(node, (child) => {
    if (!isSkipped(child)) scan(reader, child);
  });
}

function reach(reader: Reader, declaration: ts.Node): void {
  if (reader.visited.has(declaration)) return;
  reader.visited.add(declaration);
  scan(reader, declaration);
}

function nameNodeFor(exported: ts.Symbol, declaration: ts.Declaration): ts.Node {
  const own = ts.getNameOfDeclaration(declaration);
  const written = exported.declarations?.[0];
  return own !== undefined && textOf(own) === exported.name ? own : (written ?? declaration);
}

function recordBinding(reader: Reader, exported: ts.Symbol, declaration: ts.Declaration): void {
  const at = nameNodeFor(exported, declaration);
  record(reader, { at, kind: 'export', name: exported.name, owner: undefined });
  if (ts.isClassDeclaration(declaration)) {
    record(reader, { at, kind: 'class', name: exported.name, owner: undefined });
  }
}

function readExports(reader: Reader, file: ts.SourceFile): void {
  const moduleSymbol = reader.checker.getSymbolAtLocation(file);
  if (moduleSymbol === undefined) return;
  for (const exported of reader.checker.getExportsOfModule(moduleSymbol)) {
    const target =
      (exported.flags & ts.SymbolFlags.Alias) === 0
        ? exported
        : reader.checker.getAliasedSymbol(exported);
    const own = (target.declarations ?? []).filter((declaration) =>
      reader.inScope(relativeFile(reader, declaration)),
    );
    for (const declaration of own) {
      if (exported.name !== 'default') recordBinding(reader, exported, declaration);
      reach(reader, declaration);
    }
  }
}

function compilerOptions(root: string): ts.CompilerOptions {
  const read = ts.readConfigFile(path.join(root, 'tsconfig.base.json'), (file) =>
    ts.sys.readFile(file),
  );
  const config: unknown = read.config;
  const raw = read.error === undefined && isRecord(config) ? config['compilerOptions'] : undefined;
  if (!isRecord(raw)) {
    return fail(
      `tsconfig.base.json not found or not valid in ${root}: the vocabulary check reads its compilerOptions`,
    );
  }
  const converted = ts.convertCompilerOptionsFromJson(raw, root);
  return {
    ...converted.options,
    types: [],
    noLib: true,
    noEmit: true,
    composite: false,
    declaration: false,
    emitDeclarationOnly: false,
  };
}

interface Group {
  readonly files: readonly string[];
  readonly packages: readonly string[];
}

function mergeInto(merged: Map<string, Occurrence>, found: Iterable<Occurrence>): void {
  for (const occurrence of found) {
    const key = identityOf(occurrence);
    const earlier = merged.get(key);
    const packages = [
      ...new Set([...(earlier?.packages ?? []), ...occurrence.packages]),
    ].toSorted();
    merged.set(key, { ...occurrence, packages });
  }
}

function walkProgram(
  root: string,
  groups: readonly Group[],
  inScope: (file: string) => boolean,
): readonly Occurrence[] {
  const files = groups.flatMap((group) => group.files);
  if (files.length === 0) return [];
  const program = ts.createProgram(files, compilerOptions(root));
  const merged = new Map<string, Occurrence>();
  for (const group of groups) {
    const reader: Reader = {
      root,
      checker: program.getTypeChecker(),
      inScope,
      visited: new Set(),
      found: new Map(),
      packages: group.packages,
    };
    for (const file of group.files) {
      const source = program.getSourceFile(file);
      if (source !== undefined) readExports(reader, source);
    }
    mergeInto(merged, reader.found.values());
  }
  return [...merged.values()];
}

interface Published {
  readonly short: string;
  readonly name: string;
  readonly file: string;
  readonly manifest: Json;
  readonly text: string;
}

function publishedPackages(root: string): readonly Published[] {
  const packages = path.join(root, 'packages');
  if (!existsSync(packages)) return [];
  return readdirSync(packages)
    .toSorted()
    .flatMap((folder): readonly Published[] => {
      const file = path.join(packages, folder, 'package.json');
      if (!existsSync(file)) return [];
      const text = readFileSync(file, 'utf8');
      const manifest: unknown = JSON.parse(text);
      if (!isRecord(manifest) || manifest['private'] === true) return [];
      const written = manifest['name'];
      const name = typeof written === 'string' ? written : `${PACKAGE_PREFIX}${folder}`;
      return [{ short: name.replace(PACKAGE_PREFIX, ''), name, file, manifest, text }];
    });
}

function sourceEntries(pkg: Published): readonly string[] {
  const exportMap = pkg.manifest['exports'];
  if (!isRecord(exportMap)) return [];
  return Object.values(exportMap).flatMap((target) => {
    const source = isRecord(target) ? target[SOURCE_CONDITION] : undefined;
    return typeof source === 'string' ? [path.resolve(path.dirname(pkg.file), source)] : [];
  });
}

export function surfaceOccurrences(root: string): readonly Occurrence[] {
  const groups = publishedPackages(root).map((pkg) => ({
    files: sourceEntries(pkg),
    packages: [pkg.short],
  }));
  return walkProgram(root, groups, (file) => SURFACE_SOURCE.test(file));
}

export function specOccurrences(root: string): readonly Occurrence[] {
  const folder = path.join(root, SPEC_FOLDER);
  if (!existsSync(folder)) return [];
  const files = readdirSync(folder)
    .filter((name) => name.endsWith('.d.ts'))
    .toSorted()
    .map((name) => path.join(folder, name));
  return walkProgram(root, [{ files, packages: [] }], (file) => file.startsWith(`${SPEC_FOLDER}/`));
}

interface Block {
  readonly fenceLine: number;
  readonly code: string;
}

type LineRole =
  | 'text'
  | 'fence-open'
  | 'fence-body'
  | 'fence-close'
  | 'comment-open'
  | 'comment-body';

interface OpenBlock {
  readonly container: number;
  readonly fence: string | undefined;
}

interface Step {
  readonly role: LineRole;
  readonly container: number;
  readonly language: string;
  readonly open: OpenBlock | undefined;
}

interface Fence {
  readonly start: number;
  readonly stop: number;
  readonly last: number;
  readonly language: string;
}

function columnAfter(space: string, from = 0): number {
  return space
    .split('')
    .reduce(
      (column, char) => column + (char === '\t' ? TAB_WIDTH - (column % TAB_WIDTH) : 1),
      from,
    );
}

function listContentColumn(line: string, enclosing: number): number | undefined {
  const item = LIST_ITEM.exec(line);
  if (item === null) return undefined;
  const marker = columnAfter(item[1] ?? '');
  if (marker - enclosing >= TAB_WIDTH) return undefined;
  return columnAfter(item[3] ?? '', marker + (item[2]?.length ?? 0));
}

function openLists(lists: readonly number[], line: string): readonly number[] {
  if (line.trim() === '') return lists;
  const indent = leadingColumns(line);
  const outer = lists.filter((column) => column <= indent);
  const content = listContentColumn(line, outer.at(-1) ?? 0);
  return content === undefined ? outer : [...outer, content];
}

function fenceIn(pattern: RegExp, line: string, container: number): RegExpExecArray | null {
  const found = pattern.exec(line);
  const indent = columnAfter(found?.[1] ?? '');
  return found !== null && indent - container <= MAX_FENCE_INDENT ? found : null;
}

function closesFence(line: string, fence: string, container: number): boolean {
  const close = fenceIn(FENCE_CLOSE, line, container)?.[2];
  return close !== undefined && close.startsWith(fence.charAt(0)) && close.length >= fence.length;
}

function opensComment(line: string, indent: number): boolean {
  return indent < TAB_WIDTH && line.trimStart().startsWith(COMMENT_OPEN);
}

function insideBlock(block: OpenBlock, line: string): Step {
  const { container, fence } = block;
  if (fence === undefined) {
    const open = line.includes(COMMENT_CLOSE) ? undefined : block;
    return { role: 'comment-body', container, language: '', open };
  }
  if (closesFence(line, fence, container)) {
    return { role: 'fence-close', container, language: '', open: undefined };
  }
  return { role: 'fence-body', container, language: '', open: block };
}

function outsideBlock(line: string, container: number, comments: boolean): Step {
  const fence = fenceIn(FENCE_OPEN, line, container);
  if (fence?.[2] !== undefined) {
    const open = { container, fence: fence[2] };
    return { role: 'fence-open', container, language: fence[3] ?? '', open };
  }
  if (!comments || !opensComment(line, leadingColumns(line) - container)) {
    return { role: 'text', container, language: '', open: undefined };
  }
  const open = line.includes(COMMENT_CLOSE) ? undefined : { container, fence: undefined };
  return { role: 'comment-open', container, language: '', open };
}

function staysIn(block: OpenBlock | undefined, line: string): block is OpenBlock {
  return block !== undefined && (line.trim() === '' || leadingColumns(line) >= block.container);
}

function scanLines(lines: readonly string[], comments: boolean): readonly Step[] {
  let lists: readonly number[] = [];
  let open: OpenBlock | undefined;
  return lines.map((line) => {
    if (!staysIn(open, line)) lists = openLists(lists, line);
    const step = staysIn(open, line)
      ? insideBlock(open, line)
      : outsideBlock(line, lists.at(-1) ?? 0, comments);
    open = step.open;
    return step;
  });
}

function fences(lines: readonly string[]): readonly Fence[] {
  const steps = scanLines(lines, false);
  return steps.flatMap((step, start): readonly Fence[] => {
    if (step.role !== 'fence-open') return [];
    const after = steps.findIndex((next, at) => at > start && next.role !== 'fence-body');
    const stop = after < 0 ? lines.length : after;
    const last = steps[stop]?.role === 'fence-close' ? stop : stop - 1;
    return [{ start, stop, last, language: step.language }];
  });
}

function fencedBlocks(text: string): readonly Block[] {
  const lines = text.split('\n');
  return fences(lines)
    .filter((fence) => CODE_FENCES.includes(fence.language))
    .map(({ start, stop }) => ({
      fenceLine: start + 1,
      code: lines.slice(start + 1, stop).join('\n'),
    }));
}

function withoutComments(lines: readonly string[]): readonly string[] {
  const steps = scanLines(lines, true);
  return lines.map((line, at) => {
    const role = steps[at]?.role;
    if (role === 'comment-body') return '';
    if (role !== 'comment-open') return line;
    return `${line.slice(0, line.indexOf(COMMENT_OPEN))}${EMPTY_COMMENT}`;
  });
}

function proseLines(text: string): readonly string[] {
  const lines = withoutComments(text.split('\n'));
  const spans = fences(lines);
  return lines.map((line, at) =>
    spans.some(({ start, last }) => at >= start && at <= last) ? '' : line,
  );
}

function importedNames(statement: ts.Statement): readonly Declared[] {
  if (!ts.isImportDeclaration(statement)) return [];
  const bindings = statement.importClause?.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) return [];
  return bindings.elements.map((element) => ({
    at: element,
    kind: 'export',
    name: (element.propertyName ?? element.name).text,
    owner: undefined,
  }));
}

function importedFrom(statement: ts.Statement): string | undefined {
  if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
    return undefined;
  }
  const specifier = statement.moduleSpecifier.text;
  if (!specifier.startsWith(PACKAGE_PREFIX)) return undefined;
  return specifier.slice(PACKAGE_PREFIX.length).split('/')[0];
}

function snippetOccurrences(file: string, block: Block): readonly Occurrence[] {
  const source = ts.createSourceFile(
    `${file}.snippet.tsx`,
    block.code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: Occurrence[] = [];
  const add = (declared: Declared, packages: readonly string[]): void => {
    found.push(toOccurrence(declared, '', packages, block.fenceLine, file));
  };
  for (const statement of source.statements) {
    for (const declared of statementNames(statement)) add(declared, []);
    const from = importedFrom(statement);
    if (from !== undefined) for (const declared of importedNames(statement)) add(declared, [from]);
  }
  const visit = (node: ts.Node): void => {
    const declared = declaredBy(node);
    if (declared !== undefined) add(declared, []);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return found;
}

export function docOccurrences(file: string, text: string): readonly Occurrence[] {
  return fencedBlocks(text).flatMap((block) => snippetOccurrences(file, block));
}

function propertyNamed(
  value: ts.Expression | undefined,
  key: string,
): ts.PropertyAssignment | undefined {
  if (value === undefined || !ts.isObjectLiteralExpression(value)) return undefined;
  return value.properties.findLast(
    (property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) && textOf(property.name) === key,
  );
}

function lineOfExportKey(pkg: Published, key: string): number {
  const source = ts.parseJsonText(pkg.file, pkg.text);
  const exportMap = propertyNamed(source.statements[0]?.expression, 'exports')?.initializer;
  const property = propertyNamed(exportMap, key);
  if (property === undefined) return 1;
  return source.getLineAndCharacterOfPosition(property.name.getStart(source)).line + 1;
}

export function subpathOccurrences(root: string): readonly Occurrence[] {
  return publishedPackages(root).flatMap((pkg) => {
    const exportMap = pkg.manifest['exports'];
    if (!isRecord(exportMap)) return [];
    return Object.keys(exportMap).map((key): Occurrence => ({
      file: path.relative(root, pkg.file).split(path.sep).join('/'),
      line: lineOfExportKey(pkg, key),
      column: 1,
      kind: 'subpath',
      name: `${pkg.name}${key.slice(1)}`,
      packages: [pkg.short],
    }));
  });
}

function trackedDocuments(root: string): readonly string[] {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
  if (listed.status !== 0) {
    return fail(
      `listing the tracked files failed in ${root}: the vocabulary check reads the tracked documents`,
    );
  }
  return listed.stdout
    .split('\0')
    .filter((file) => DOC_FILE.test(file) || LLMS_FILE.test(file))
    .filter((file) => !matchesGlob(EXCLUDED_DOCS, file));
}

function documentOccurrences(root: string): readonly Occurrence[] {
  return trackedDocuments(root).flatMap((file) => {
    const where = path.join(root, file);
    return existsSync(where) ? docOccurrences(file, readFileSync(where, 'utf8')) : [];
  });
}

function readIfPresent(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

interface Inputs {
  readonly vocabulary: Vocabulary;
  readonly allow: readonly AllowEntry[];
}

function load(root: string): Inputs {
  const vocabularyText = readIfPresent(path.join(root, VOCABULARY_FILE));
  if (vocabularyText === undefined) {
    return fail(`${VOCABULARY_FILE} is missing: the vocabulary check reads it`);
  }
  const allowText = readIfPresent(path.join(root, ALLOW_FILE));
  return {
    vocabulary: parseVocabulary(vocabularyText),
    allow: allowText === undefined ? [] : parseAllow(allowText),
  };
}

function reportAllow(
  allow: readonly AllowEntry[],
  findings: readonly Finding[],
  today: string,
): void {
  allow.forEach((entry, index) => {
    const at = String(index);
    if (!isLive(entry, today)) {
      console.error(`vocabulary allow entry ${at} expired on ${entry.expires}`);
      return;
    }
    console.error(
      `warning: vocabulary allow entry ${at} (${entry.path}) tolerates ${entry.names.join(', ')} until ${entry.expires}: ${entry.reason}`,
    );
    for (const name of entry.names) {
      const used = findings.some((found) => found.file === entry.path && found.name === name);
      if (!used) console.log(`notice: allow entry ${at} name ${name} matched nothing`);
    }
  });
}

function checkTable(root: string, table: string): boolean {
  if (readIfPresent(path.join(root, TABLE_FILE)) === table) return true;
  console.error(`${TABLE_FILE} is stale: run node tools/scripts/vocabulary-check.ts --write`);
  return false;
}

function checkGlossary(root: string, vocabulary: Vocabulary, table: string): boolean {
  const state = checkG4(readIfPresent(path.join(root, G4_FILE)) ?? '', table);
  const active = vocabulary.g4Table === 'active';
  if (state === 'differs') {
    console.error(
      `${G4_FILE}: the "${G4_HEADING}" differs from ${TABLE_FILE}: paste the generated table into Drive G4`,
    );
    return false;
  }
  if (state === 'absent' && active) {
    console.error(`G4 has no "${G4_HEADING}": it is required once g4Table is "active"`);
    return false;
  }
  if (state === 'absent') {
    console.log(
      `notice: G4 has no "${G4_HEADING}" yet: paste ${TABLE_FILE} into Drive G4 (${G4_ISSUE})`,
    );
  } else if (!active) {
    console.log(`notice: G4 mirrors the vocabulary table: set g4Table to "active" (${G4_ISSUE})`);
  }
  return true;
}

function scanRoot(root: string, inputs: Inputs, today: string): boolean {
  const occurrences = [
    ...surfaceOccurrences(root),
    ...specOccurrences(root),
    ...documentOccurrences(root),
    ...subpathOccurrences(root),
  ];
  const findings = findBanned(inputs.vocabulary, occurrences);
  const { reported, tolerated } = applyAllow(findings, inputs.allow, today);
  for (const finding of reported) console.error(formatFinding(finding));
  reportAllow(inputs.allow, findings, today);
  const review = inputs.vocabulary.entries.filter((entry) => entry.where.length === 0).length;
  console.log(
    `vocabulary: ${String(occurrences.length)} names, ${String(reported.length)} findings, ${String(tolerated.length)} tolerated`,
  );
  console.log(`${String(review)} entries are review only`);
  return reported.length === 0 && inputs.allow.every((entry) => isLive(entry, today));
}

function execute(args: readonly string[], root: string, today: string): number {
  const inputs = load(root);
  const table = renderTable(inputs.vocabulary);
  if (args.includes('--write')) {
    const file = path.join(root, TABLE_FILE);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, table);
    console.log(`wrote ${TABLE_FILE}`);
    return 0;
  }
  const clean = scanRoot(root, inputs, today);
  const fresh = checkTable(root, table);
  const mirrored = checkGlossary(root, inputs.vocabulary, table);
  return clean && fresh && mirrored ? 0 : 1;
}

export function main(
  args: readonly string[],
  cwd: string,
  today: string = new Date().toISOString().slice(0, 10),
): Promise<number> {
  const unknown = args.filter((arg) => arg !== '--write');
  if (unknown.length > 0) {
    console.error(`unknown option: ${unknown.join(' ')}`);
    return Promise.resolve(2);
  }
  try {
    return Promise.resolve(execute(args, cwd, today));
  } catch (error) {
    if (error instanceof Error && error.name === 'VocabularyError') {
      console.error(error.message);
      return Promise.resolve(2);
    }
    throw error;
  }
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
