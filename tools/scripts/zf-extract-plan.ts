import path from 'node:path';
import ts from 'typescript';
import { settleSync } from '@better-effect/kernel';
import { parseSource } from './airlocks/zf-extract-io.ts';
import { causeOf, panic } from '@better-effect/core';

export interface PackageInfo {
  readonly folder: string;
  readonly name: string;
}

export type OwnerTable = Readonly<Record<string, readonly string[]>>;

export interface ImportRef {
  readonly specifier: string;
  readonly start: number;
  readonly end: number;
}

export interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export type Rewrite =
  | { readonly kind: 'keep' }
  | { readonly kind: 'set'; readonly specifier: string }
  | { readonly kind: 'hand'; readonly specifier: string }
  | { readonly kind: 'unlisted'; readonly target: string }
  | { readonly kind: 'refuse'; readonly target: string; readonly owner: string };

export interface RewriteInput {
  readonly from: string;
  readonly specifier: string;
  readonly owner: string;
  readonly index: ReadonlyMap<string, string>;
  readonly extracted: ReadonlySet<string>;
}

const SCOPE = '@better-effect/';
const FACTORY_SCOPE = `${SCOPE}zf-`;
const TELEMETRY_NAME = `${SCOPE}tools-otel-report`;
const TYPESCRIPT_EXTENSION = '.ts';
const INTERNAL = 'internal';
const HAND_PATTERN = /import\.meta\.(?:dirname|filename|url|resolve)/gu;

const factory = (folder: string, name: string = path.posix.basename(folder)): PackageInfo =>
  Object.freeze({ folder, name: `${FACTORY_SCOPE}${name}` });

export const PACKAGES: Readonly<Record<string, PackageInfo>> = Object.freeze({
  model: factory('contracts/model'),
  ports: factory('contracts/ports'),
  'harness-contract': factory('contracts/harness', 'harness-contract'),
  'session-host-contract': factory('contracts/session-host', 'session-host-contract'),
  'harness-claude': factory('harnesses/claude', 'harness-claude'),
  'harness-codex': factory('harnesses/codex', 'harness-codex'),
  'harness-grok': factory('harnesses/grok', 'harness-grok'),
  'harness-opencode': factory('harnesses/opencode', 'harness-opencode'),
  herdr: factory('adapters/session-host-herdr'),
  'tracker-github': factory('adapters/tracker-github'),
  git: factory('adapters/git'),
  'host-node': factory('adapters/host-node'),
  telemetry: Object.freeze({ folder: 'adapters/telemetry', name: TELEMETRY_NAME }),
  'process-rules': factory('domain/process-rules'),
  state: factory('domain/state'),
  eligibility: factory('domain/eligibility'),
  claims: factory('domain/claims'),
  worktrees: factory('domain/worktrees'),
  'work-order': factory('domain/work-order'),
  effects: factory('domain/effects'),
  gates: factory('domain/gates'),
  sessions: factory('domain/sessions'),
  jobs: factory('domain/jobs'),
  director: factory('domain/director'),
  cli: factory('apps/cli'),
});

const FILE_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({
  'harness/testkit': 'testkit/cases',
  'harness/fake': 'testkit/fake',
  'harness/index': 'harness-index',
  telemetry: 'director-reader',
});

const HARNESS_FOLDER = 'harness/';

export function targetOf(module: string): string {
  const override = FILE_OVERRIDES[module];
  if (override !== undefined) return `${override}${TYPESCRIPT_EXTENSION}`;
  const name = module.startsWith(HARNESS_FOLDER) ? module.slice(HARNESS_FOLDER.length) : module;
  return `${name}${TYPESCRIPT_EXTENSION}`;
}

export function ownerIndex(table: OwnerTable): ReadonlyMap<string, string> {
  const index = new Map<string, string>();
  for (const [owner, modules] of Object.entries(table)) {
    for (const module of modules) index.set(module, owner);
  }
  return index;
}

export function resolveRelative(from: string, specifier: string): string | undefined {
  if (!specifier.startsWith('.') || !specifier.endsWith(TYPESCRIPT_EXTENSION)) return undefined;
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
  return joined.startsWith('..') ? undefined : joined.slice(0, -TYPESCRIPT_EXTENSION.length);
}

function relativeSpecifier(fromFile: string, toFile: string): string {
  const relative = path.posix.relative(path.posix.dirname(fromFile), toFile);
  return relative.startsWith('.') ? relative : `./${relative}`;
}

export function deepSpecifier(owner: string, module: string): string {
  const info = PACKAGES[owner];
  return `${info?.name ?? owner}/${INTERNAL}/${targetOf(module)}`;
}

export function rewriteSpecifier(input: RewriteInput): Rewrite {
  const { from, specifier, owner, index, extracted } = input;
  if (!specifier.startsWith('.')) return { kind: 'keep' };
  const target = resolveRelative(from, specifier);
  if (target === undefined) return { kind: 'hand', specifier };
  const targetOwner = index.get(target);
  if (targetOwner === undefined) return { kind: 'unlisted', target };
  if (targetOwner === owner) {
    return {
      kind: 'set',
      specifier: relativeSpecifier(targetOf(from), targetOf(target)),
    };
  }
  if (!extracted.has(target)) return { kind: 'refuse', target, owner: targetOwner };
  return { kind: 'set', specifier: deepSpecifier(targetOwner, target) };
}

export function sourceOf(text: string): ts.SourceFile {
  const parsed = parseSource(text);
  return parsed.kind === 'ok' ? parsed.value : panic(causeOf(parsed));
}

function literalRef(node: ts.Node | undefined): ImportRef | undefined {
  if (node === undefined || !ts.isStringLiteral(node)) return undefined;
  return { specifier: node.text, start: node.getStart() + 1, end: node.getEnd() - 1 };
}

function specifierNodeOf(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  const dynamic = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
  return dynamic ? node.arguments[0] : undefined;
}

function refsIn(node: ts.Node, refs: ImportRef[]): void {
  const literal = literalRef(specifierNodeOf(node));
  if (literal !== undefined) refs.push(literal);
  ts.forEachChild(node, (child) => {
    refsIn(child, refs);
  });
}

export function importsOf(text: string): readonly ImportRef[] {
  const refs: ImportRef[] = [];
  refsIn(sourceOf(text), refs);
  return refs;
}

export function handWarnings(text: string): readonly string[] {
  return [...new Set(Array.from(text.matchAll(HAND_PATTERN), (match) => match[0]))].toSorted();
}

export function applyEdits(text: string, edits: readonly Edit[]): string {
  let result = text;
  for (const edit of edits.toSorted((a, b) => b.start - a.start)) {
    result = `${result.slice(0, edit.start)}${edit.text}${result.slice(edit.end)}`;
  }
  return result;
}

export function shimText(
  specifier: string,
  values: readonly string[],
  types: readonly string[],
): string {
  const lines: string[] = [];
  if (values.length > 0)
    lines.push(`export { ${values.toSorted().join(', ')} } from '${specifier}';`);
  if (types.length > 0)
    lines.push(`export type { ${types.toSorted().join(', ')} } from '${specifier}';`);
  return `${lines.join('\n')}\n`;
}

export function isShimText(text: string): boolean {
  const { statements } = sourceOf(text);
  return (
    statements.length > 0 &&
    statements.every(
      (statement) =>
        ts.isExportDeclaration(statement) &&
        statement.exportClause !== undefined &&
        ts.isNamedExports(statement.exportClause) &&
        statement.moduleSpecifier !== undefined &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text.startsWith(SCOPE) &&
        statement.moduleSpecifier.text.includes(`/${INTERNAL}/`),
    )
  );
}

export function shimProblems(text: string): readonly string[] {
  const { statements } = sourceOf(text);
  return statements
    .filter(
      (statement) =>
        !(
          ts.isExportDeclaration(statement) &&
          statement.exportClause !== undefined &&
          ts.isNamedExports(statement.exportClause) &&
          statement.moduleSpecifier !== undefined &&
          ts.isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text.includes(`/${INTERNAL}/`)
        ),
    )
    .map((statement) => statement.getText().split('\n')[0] ?? '');
}

export function packageNameOf(specifier: string): string | undefined {
  if (!specifier.startsWith(SCOPE)) return undefined;
  const [scope = '', name = ''] = specifier.split('/');
  return `${scope}/${name}`;
}

function sectionNames(parsed: unknown, section: string): readonly string[] {
  const entries: unknown =
    typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, section) : undefined;
  return typeof entries === 'object' && entries !== null ? Object.keys(entries) : [];
}

export function declaredOf(manifestText: string): ReadonlySet<string> {
  const parsed = settleSync((): unknown => JSON.parse(manifestText));
  if (parsed.kind !== 'ok') return new Set<string>();
  return new Set(
    ['dependencies', 'devDependencies'].flatMap((section) => sectionNames(parsed.value, section)),
  );
}
