import path from 'node:path';
import ts from 'typescript';
import { PUBLIC_ENTRIES } from './changed-lint-public.ts';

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

export function declarationKindAt(text: string, line: number, column: number): DeclarationKind {
  const source = ts.createSourceFile(SOURCE_NAME, text, ts.ScriptTarget.Latest, false);
  const lineStart = source.getLineStarts()[line - 1];
  if (lineStart === undefined || column < 1) return 'unknown';
  const chain = chainAt(source, source, lineStart + column - 1);
  const hit = chain.toReversed().find((node) => isMemberNode(node) || isExportNode(node));
  if (hit === undefined) return 'unknown';
  return isMemberNode(hit) ? 'member' : 'export';
}

export interface DocFinding {
  readonly file: string;
  readonly text: string;
}

export interface SourceLayout {
  readonly distDir: string;
  readonly sourceDir: string;
}

const DECLARATION_SUFFIX = '.d.ts';
const SOURCE_SUFFIXES: readonly string[] = ['.ts', '.tsx', '.mts'];

function describeFinding(message: UndocumentedMessage, root: string): DocFinding {
  const file = path.relative(root, message.file).split(path.sep).join('/');
  const text = `${file}:${String(message.line)}: ${UNDOCUMENTED_MESSAGE_ID} ${message.text} ${DOC_HINT}`;
  return { file, text };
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
    .map((message) => describeFinding(message, root));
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
  readonly sourceOf: (distFile: string) => string | undefined;
}

export function docVerdict(findings: readonly DocFinding[], scope: DocScope): DocVerdict {
  const { project, changed, sourceOf } = scope;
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
  for (const { file, text } of findings) {
    const source = sourceOf(file);
    if (source === undefined) unmapped.add(file);
    const touched = source === undefined ? packageSourceTouched : changed.includes(source);
    (touched ? failures : warnings).push(text);
  }
  const notes = [...unmapped].map(
    (file) => `${file} has no source file: judged by the src folder of package ${project}`,
  );
  return { failures, warnings, notes };
}
