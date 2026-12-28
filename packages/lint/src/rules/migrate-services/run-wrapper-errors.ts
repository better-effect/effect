import type { SourceCode } from '@oxlint/plugins';
import { identifierName, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaredNames, emittedName } from '../../kit/emitted-names.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';

const ERROR_OF = 'ErrorOf';
const RETURN_TYPE = 'ReturnType';

interface NamedOperand {
  readonly node: NodeRecord;
  readonly name: string;
  readonly query: string;
}

function returnQuery(sourceCode: SourceCode, callee: NodeRecord, name: string): string {
  const visible = visibleVariable(scopeAt(sourceCode, callee), RETURN_TYPE);
  return visible === undefined || visible.defs.length === 0
    ? `${RETURN_TYPE}<typeof ${name}>`
    : `typeof ${name} extends (...args: never) => infer R ? R : never`;
}

function namedOperand(sourceCode: SourceCode, operand: NodeRecord): NamedOperand | undefined {
  const name = identifierName(operand);
  if (name !== undefined) return { node: operand, name, query: `typeof ${name}` };
  const callee = operand['callee'];
  if (operand['type'] !== 'CallExpression' || !isRecord(callee)) return undefined;
  const called = identifierName(callee);
  return called === undefined
    ? undefined
    : { node: callee, name: called, query: returnQuery(sourceCode, callee, called) };
}

export function isRelativeImport(declaration: unknown): boolean {
  const source = isRecord(declaration) ? declaration['source'] : undefined;
  return isRecord(source) && typeof source['value'] === 'string' && source['value'].startsWith('.');
}

function isDeclaredHere(sourceCode: SourceCode, named: NamedOperand): boolean {
  const scope = scopeAt(sourceCode, named.node);
  const definition = visibleVariable(scope, named.name)?.defs[0];
  if (definition === undefined) return false;
  return definition.type !== 'ImportBinding' || isRelativeImport(definition.parent);
}

export function runWrapperErrors(
  sourceCode: SourceCode,
  operand: NodeRecord,
  runtimeName: string,
): string {
  const named = namedOperand(sourceCode, operand);
  if (named === undefined || !isDeclaredHere(sourceCode, named)) return '';
  const errorOf = emittedName(sourceCode, ERROR_OF);
  if (errorOf !== ERROR_OF && !declaredNames(sourceCode).has(errorOf)) return '';
  return `<{ errors: ${errorOf}<${named.query}> | ${errorOf}<typeof ${runtimeName}> }>`;
}
