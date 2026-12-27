import type { SourceCode } from '@oxlint/plugins';
import { asNode, entityPath, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export type DefectTextPlan =
  | { readonly kind: 'fallback' }
  | { readonly kind: 'fix'; readonly text: string };

const FREE_PARENTS: ReadonlySet<string> = new Set([
  'ArrayExpression',
  'TemplateLiteral',
  'ReturnStatement',
  'VariableDeclarator',
  'ArrowFunctionExpression',
  'ExpressionStatement',
  'AssignmentExpression',
  'Property',
  'CallExpression',
  'NewExpression',
]);

function isSimpleValue(node: unknown): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] === 'Identifier') return true;
  return (
    node['type'] === 'MemberExpression' &&
    node['computed'] !== true &&
    node['optional'] !== true &&
    isRecord(node['property']) &&
    node['property']['type'] === 'Identifier' &&
    isSimpleValue(node['object'])
  );
}

function causeArgs(
  call: unknown,
  member: string,
  bindings: Bindings,
): readonly NodeRecord[] | undefined {
  if (!isRecord(call) || call['type'] !== 'CallExpression' || !isRecord(call['callee'])) {
    return undefined;
  }
  const used = resolveEffectMember(asNode(call['callee']), bindings);
  return used?.module === 'Cause' && used.member === member
    ? nodesOf(call['arguments'])
    : undefined;
}

function isFreePosition(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return true;
  const type = String(parent['type']);
  if (type === 'ConditionalExpression') return parent['test'] !== node;
  if (type === 'CallExpression') return parent['callee'] !== node;
  if (type === 'Property') return parent['value'] === node;
  return FREE_PARENTS.has(type);
}

export function isCausePretty(call: NodeRecord, bindings: Bindings): boolean {
  return causeArgs(call, 'pretty', bindings) !== undefined;
}

function thrownText(sourceCode: SourceCode, thrown: NodeRecord): string | undefined {
  const node = asNode(thrown);
  return sourceCode.getCommentsInside(node).length === 0
    ? sourceCode.getText(node)
    : entityPath(thrown);
}

export function planDefectText(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
): DefectTextPlan {
  const [cause, ...rest] = causeArgs(call, 'pretty', bindings) ?? [];
  const dieArgs = causeArgs(cause, 'die', bindings);
  const thrown = dieArgs?.length === 1 ? dieArgs[0] : undefined;
  if (rest.length > 0 || thrown === undefined || !isSimpleValue(thrown)) {
    return { kind: 'fallback' };
  }
  const x = thrownText(sourceCode, thrown);
  if (x === undefined) return { kind: 'fallback' };
  const expression = `${x} instanceof Error ? ${x}.stack ?? ${x}.message : String(${x})`;
  return {
    kind: 'fix',
    text: isFreePosition(call) ? expression : `(${expression})`,
  };
}
