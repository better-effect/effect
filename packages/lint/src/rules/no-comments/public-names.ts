import type { Comment, Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, identifierName, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';
import { isDocBlock } from './doc-shape.ts';
import type { NoCommentsOptions } from './options.ts';

export const DEFAULT_EXPORT_NAME = 'default';

export const NAMED_DECLARATION_KINDS: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'ClassDeclaration',
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
  'TSEnumDeclaration',
]);

export function publicNamesOf(options: NoCommentsOptions, filename: string): ReadonlySet<string> {
  const path = filename.replaceAll('\\', '/');
  const key = Object.keys(options.publicExports).find(
    (candidate) => path === candidate || path.endsWith(`/${candidate}`),
  );
  return new Set(key === undefined ? [] : options.publicExports[key]);
}

function namesOfDeclaration(node: NodeRecord): readonly string[] {
  if (node['type'] === 'VariableDeclaration') {
    const declarations = node['declarations'];
    const list: readonly unknown[] = Array.isArray(declarations) ? declarations : [];
    return list.flatMap((declarator) => {
      const name = isRecord(declarator) ? identifierName(declarator['id']) : undefined;
      return name === undefined ? [] : [name];
    });
  }
  const name = NAMED_DECLARATION_KINDS.has(String(node['type']))
    ? identifierName(node['id'])
    : undefined;
  return name === undefined ? [] : [name];
}

export function declaredNames(statement: NodeRecord): readonly string[] {
  if (statement['type'] === 'ExportDefaultDeclaration') return [DEFAULT_EXPORT_NAME];
  const inner = statement['declaration'];
  const target =
    statement['type'] === 'ExportNamedDeclaration' && isRecord(inner) ? inner : statement;
  return namesOfDeclaration(target);
}

export function attachedDoc(
  statement: NodeRecord,
  previous: NodeRecord | undefined,
  sourceCode: SourceCode,
  names: ReadonlySet<string>,
): Comment | undefined {
  if (!declaredNames(statement).some((name) => names.has(name))) return undefined;
  const lineOf = (index: number): number => sourceCode.getLocFromIndex(index).line;
  const previousEnd = previous === undefined ? 0 : lineOf(rangeOf(previous)[1]);
  return sourceCode
    .getCommentsBefore(asNode(statement))
    .filter(isDocBlock)
    .filter((comment) => lineOf(comment.range[0]) > previousEnd)
    .at(-1);
}

export function attachedDocStarts(
  program: Node,
  sourceCode: SourceCode,
  names: ReadonlySet<string>,
): ReadonlySet<number> {
  const statements = listOf(asRecord(program)['body']).filter(isRecord);
  const starts = statements.flatMap((statement, index) => {
    const doc = attachedDoc(statement, statements[index - 1], sourceCode, names);
    return doc === undefined ? [] : [doc.range[0]];
  });
  return new Set(starts);
}
