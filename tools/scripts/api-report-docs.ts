import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { causeOf, panic } from '@better-effect/core';
import { DEFAULT_BASE, changedPaths } from '@better-effect/tools-changed-files/changed-files';
import ts from 'typescript';
import { PUBLIC_ENTRIES } from '../config/lint/public-entries.ts';
import { readDeclarations } from './airlocks/api-report-io.ts';
import { projectRootOf } from './api-report-settings.ts';
import { publicExportsOf } from './changed-lint-public.ts';
import type { PublicExports } from './changed-lint-public.ts';

export const UNDOCUMENTED_MESSAGE_ID = 'ae-undocumented';

export const DOC_HINT =
  'Add a doc block above it: one summary sentence and one @see link (DL-217).';

export type DeclarationKind = 'export' | 'member' | 'unknown';

export interface UndocumentedMessage {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly text: string;
}

const SOURCE_NAME = 'declarations.d.ts';

function isMemberNode(node: ts.Node): boolean {
  return (
    ts.isClassElement(node) ||
    ts.isTypeElement(node) ||
    ts.isEnumMember(node) ||
    ts.isParameter(node)
  );
}

function isExportNode(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node) ||
    ts.isModuleDeclaration(node) ||
    ts.isVariableDeclaration(node) ||
    ts.isVariableStatement(node)
  );
}

function chainAt(node: ts.Node, source: ts.SourceFile, position: number): readonly ts.Node[] {
  const child = ts.forEachChild(node, (candidate) =>
    candidate.getStart(source) <= position && position < candidate.end ? candidate : undefined,
  );
  return child === undefined ? [] : [child, ...chainAt(child, source, position)];
}

function declarationAt(text: string, line: number, column: number): ts.Node | undefined {
  const source = ts.createSourceFile(SOURCE_NAME, text, ts.ScriptTarget.Latest, true);
  const lineStart = source.getLineStarts()[line - 1];
  if (lineStart === undefined || column < 1) return undefined;
  const chain = chainAt(source, source, lineStart + column - 1);
  return chain.toReversed().find((node) => isMemberNode(node) || isExportNode(node));
}

export function declarationKindAt(text: string, line: number, column: number): DeclarationKind {
  const hit = declarationAt(text, line, column);
  if (hit === undefined) return 'unknown';
  return isMemberNode(hit) ? 'member' : 'export';
}

function nameOf(node: ts.Node | undefined): string | undefined {
  if (node === undefined) return undefined;
  if (ts.isVariableStatement(node)) return nameOf(node.declarationList.declarations[0]);
  const name = ts.isVariableDeclaration(node)
    ? node.name
    : ts.getNameOfDeclaration(namedDeclaration(node));
  return name !== undefined && ts.isIdentifier(name) ? name.text : undefined;
}

function namedDeclaration(node: ts.Node): ts.Declaration | undefined {
  return ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node)
    ? node
    : undefined;
}

export interface DocFinding {
  readonly file: string;
  readonly name?: string | undefined;
  readonly text: string;
}

export interface SourceLayout {
  readonly distDir: string;
  readonly sourceDir: string;
}

const DECLARATION_SUFFIX = '.d.ts';
const SOURCE_SUFFIXES: readonly string[] = ['.ts', '.tsx', '.mts'];

function describeFinding(
  message: UndocumentedMessage,
  root: string,
  declaration: string | undefined,
): DocFinding {
  const file = path.relative(root, message.file).split(path.sep).join('/');
  const text = `${file}:${String(message.line)}: ${UNDOCUMENTED_MESSAGE_ID} ${message.text} ${DOC_HINT}`;
  const name =
    declaration === undefined
      ? undefined
      : nameOf(declarationAt(declaration, message.line, message.column));
  return { file, name, text };
}

export function undocumentedExports(
  messages: readonly UndocumentedMessage[],
  texts: ReadonlyMap<string, string>,
  root: string,
): readonly DocFinding[] {
  return messages
    .filter((message) => {
      const text = texts.get(message.file);
      return (
        text === undefined || declarationKindAt(text, message.line, message.column) !== 'member'
      );
    })
    .map((message) => describeFinding(message, root, texts.get(message.file)));
}

export function sourceFileOf(
  distFile: string,
  layout: SourceLayout,
  exists: (file: string) => boolean,
): string | undefined {
  const prefix = `${layout.distDir}/`;
  if (!distFile.startsWith(prefix) || !distFile.endsWith(DECLARATION_SUFFIX)) return undefined;
  const stem = distFile.slice(prefix.length, -DECLARATION_SUFFIX.length);
  return SOURCE_SUFFIXES.map((suffix) => `${layout.sourceDir}/${stem}${suffix}`).find(exists);
}

export interface DocVerdict {
  readonly failures: readonly string[];
  readonly warnings: readonly string[];
  readonly notes: readonly string[];
}

export interface DocScope {
  readonly project: string;
  readonly changed: readonly string[] | undefined;
  readonly publicExports: PublicExports;
  readonly sourceOf: (distFile: string) => string | undefined;
}

function acceptsDocBlock(
  publicExports: PublicExports,
  source: string | undefined,
  name: string | undefined,
): boolean {
  if (source === undefined || name === undefined) return true;
  return (publicExports[source] ?? []).includes(name);
}

export function docVerdict(findings: readonly DocFinding[], scope: DocScope): DocVerdict {
  const { project, changed, publicExports, sourceOf } = scope;
  if (changed === undefined) {
    return { failures: findings.map(({ text }) => text), warnings: [], notes: [] };
  }
  const folder = `packages/${project}/src/`;
  if (!PUBLIC_ENTRIES.some((entry) => entry.startsWith(folder))) {
    return { failures: [], warnings: [], notes: [] };
  }
  const packageSourceTouched = changed.some((file) => file.startsWith(folder));
  const failures: string[] = [];
  const warnings: string[] = [];
  const unmapped = new Set<string>();
  const refused = new Set<string>();
  for (const { file, name, text } of findings) {
    const source = sourceOf(file);
    if (!acceptsDocBlock(publicExports, source, name)) {
      refused.add(
        `${source ?? file}: ${name ?? ''} needs no doc block, because no-comments refuses one: publicExportsOf does not list it`,
      );
      continue;
    }
    if (source === undefined) unmapped.add(file);
    const touched = source === undefined ? packageSourceTouched : changed.includes(source);
    (touched ? failures : warnings).push(text);
  }
  const judged = [...unmapped].map(
    (file) => `${file} has no source file: judged by the src folder of package ${project}`,
  );
  return { failures, warnings, notes: [...refused, ...judged] };
}

export interface DocSubject {
  readonly root: string;
  readonly project: string;
}

const BUILD_CONFIG = 'rslib.config.ts';
const DIST_ROOT = /root:\s*'(?:\.\/)?([^']+)'/u;
const DEFAULT_DIST = 'dist';
const DEFAULT_SOURCE = 'src';

function layoutOf(subject: DocSubject): SourceLayout {
  const projectRoot = projectRootOf(subject.root, subject.project);
  const folder = `packages/${subject.project}`;
  const config = path.join(projectRoot, 'tsconfig.lib.json');
  const parsed = ts.readConfigFile(config, (file) => ts.sys.readFile(file));
  const options =
    parsed.config === undefined
      ? undefined
      : ts.parseJsonConfigFileContent(parsed.config, ts.sys, projectRoot).options;
  const sourceDir =
    options?.rootDir === undefined
      ? DEFAULT_SOURCE
      : path.relative(projectRoot, options.rootDir).split(path.sep).join('/');
  const build = path.join(projectRoot, BUILD_CONFIG);
  const distDir = existsSync(build)
    ? (DIST_ROOT.exec(readFileSync(build, 'utf8'))?.[1] ?? DEFAULT_DIST)
    : DEFAULT_DIST;
  return { distDir: `${folder}/${distDir}`, sourceDir: `${folder}/${sourceDir}` };
}

export async function docFailures(
  subject: DocSubject,
  messages: readonly UndocumentedMessage[],
): Promise<readonly string[]> {
  const declarations = await readDeclarations(messages.map((message) => message.file));
  if (declarations.kind === 'failure') return [declarations.error.message];
  if (declarations.kind !== 'ok') return panic(causeOf(declarations));
  const changed = changedPaths(subject.root, DEFAULT_BASE, process.env);
  const layout = layoutOf(subject);
  const verdict = docVerdict(undocumentedExports(messages, declarations.value, subject.root), {
    project: subject.project,
    changed: changed.ok ? changed.files : undefined,
    publicExports: publicExportsOf(subject.root),
    sourceOf: (file) =>
      sourceFileOf(file, layout, (candidate) => existsSync(path.join(subject.root, candidate))),
  });
  for (const note of verdict.notes) console.warn(`note: ${note}`);
  for (const warning of verdict.warnings) console.warn(`warning: ${warning}`);
  return verdict.failures;
}
