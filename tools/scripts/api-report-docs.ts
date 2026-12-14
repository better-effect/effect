import path from 'node:path';
import ts from 'typescript';

export const UNDOCUMENTED_MESSAGE_ID = 'ae-undocumented';

export const DOC_HINT =
  'Add a doc block above it: one summary sentence and one @see link (DL-217).';

export const DOC_GATE_PENDING: readonly string[] = Object.freeze([
  'cache',
  'cli',
  'core',
  'kernel',
  'lint',
  'schedule',
  'schema',
  'test',
  'wire',
]);

export type DeclarationKind = 'export' | 'member' | 'unknown';

export interface UndocumentedMessage {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly text: string;
}

const SOURCE_NAME = 'declarations.d.ts';

export const STALE_PENDING_MESSAGE =
  'is on DOC_GATE_PENDING but has no undocumented public export: remove it from the list in tools/scripts/api-report-docs.ts';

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

function describeFinding(message: UndocumentedMessage, root: string): string {
  const file = path.relative(root, message.file).split(path.sep).join('/');
  return `${file}:${String(message.line)}: ${UNDOCUMENTED_MESSAGE_ID} ${message.text} ${DOC_HINT}`;
}

export function undocumentedExports(
  messages: readonly UndocumentedMessage[],
  texts: ReadonlyMap<string, string>,
  root: string,
): readonly string[] {
  return messages
    .filter((message) => {
      const text = texts.get(message.file);
      return (
        text === undefined || declarationKindAt(text, message.line, message.column) !== 'member'
      );
    })
    .map((message) => describeFinding(message, root));
}

export function docOutcome(
  project: string,
  findings: readonly string[],
  pending: readonly string[] = DOC_GATE_PENDING,
): readonly string[] {
  if (!pending.includes(project)) return findings;
  return findings.length > 0 ? [] : [`${project} ${STALE_PENDING_MESSAGE}`];
}
