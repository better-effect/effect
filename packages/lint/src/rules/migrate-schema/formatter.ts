import type { SourceCode } from '@oxlint/plugins';
import { asRecord, isHostNode, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideModelClass } from './model-class.ts';
import { nameOf, schemaMember } from './model.ts';
import type { Bindings } from './model.ts';
import { declaredVariablesAt, listOf } from '../../kit/node-guards.ts';

export interface Formatter {
  readonly declaration: NodeRecord;

  readonly removable: boolean;
}

export function isIssueRead(node: unknown): node is NodeRecord {
  return (
    isRecord(node) &&
    node['type'] === 'MemberExpression' &&
    node['computed'] !== true &&
    nameOf(node['property']) === 'issue'
  );
}

function isConvertibleUse(use: NodeRecord): boolean {
  const call = parentOf(use);
  if (call?.['type'] !== 'CallExpression' || call['callee'] !== use) return false;
  const args = listOf(call['arguments']);
  return args.length === 1 && isIssueRead(args[0]);
}

function isFactoryCall(init: unknown, bindings: Bindings): boolean {
  return (
    isRecord(init) &&
    init['type'] === 'CallExpression' &&
    schemaMember(init['callee'], bindings, 'SchemaIssue') === 'makeFormatterStandardSchemaV1'
  );
}

function formatterOf(
  sourceCode: SourceCode,
  statement: NodeRecord,
  bindings: Bindings,
): readonly [string, Formatter] | undefined {
  if (statement['type'] !== 'VariableDeclaration') return undefined;
  const declarators = nodesOf(statement['declarations']);
  const [declarator] = declarators;
  if (declarators.length !== 1 || declarator === undefined) return undefined;
  const name = nameOf(declarator['id']);
  if (name === undefined || !isFactoryCall(declarator['init'], bindings)) return undefined;
  const uses = declaredVariablesAt(sourceCode, declarator)
    .flatMap((variable) => variable.references)
    .flatMap((reference) =>
      isHostNode(reference.identifier) ? [asRecord(reference.identifier)] : [],
    )
    .filter((identifier) => identifier !== declarator['id']);
  const removable = uses.every(
    (use) => isConvertibleUse(use) && !isInsideModelClass(use, bindings),
  );
  return [name, { declaration: statement, removable }];
}

export function collectFormatters(
  sourceCode: SourceCode,
  program: NodeRecord,
  bindings: Bindings,
): ReadonlyMap<string, Formatter> {
  const found = new Map<string, Formatter>();
  for (const statement of nodesOf(program['body'])) {
    const entry = formatterOf(sourceCode, statement, bindings);
    if (entry !== undefined) found.set(entry[0], entry[1]);
  }
  return found;
}
