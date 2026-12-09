import { isNode, isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { hoistsFromGenerator } from '../migrate-cache/hoist.ts';
import { listOf } from '../../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

function isConstruction(node: unknown, bindings: Bindings): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const used = effectMemberOf(node['callee'], bindings);
  return isMember(used, 'Cache', 'make') || isMember(used, 'Cache', 'makeWith');
}

function isMemoOperand(node: unknown, bindings: Bindings): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  if (isConstruction(node, bindings)) return true;
  const args = listOf(node['arguments']);
  return (
    isMember(effectMemberOf(node['callee'], bindings), 'Effect', 'map') &&
    args.length === 2 &&
    isConstruction(args[0], bindings)
  );
}

function soleConst(statement: NodeRecord): NodeRecord | undefined {
  const declarations = statement['declarations'];
  return statement['type'] === 'VariableDeclaration' &&
    statement['kind'] === 'const' &&
    Array.isArray(declarations) &&
    declarations.length === 1
    ? isNode(declarations[0])
      ? declarations[0]
      : undefined
    : undefined;
}

function yieldedConst(
  statement: NodeRecord,
): readonly [string, NodeRecord, NodeRecord] | undefined {
  const declarator = soleConst(statement);
  const id = declarator?.['id'];
  const init = declarator?.['init'];
  if (!isRecord(id) || id['type'] !== 'Identifier' || !isRecord(init)) return undefined;
  const operand = init['argument'];
  return init['type'] === 'YieldExpression' && init['delegate'] === true && isRecord(operand)
    ? [String(id['name']), init, operand]
    : undefined;
}

export function hoistedMemos(body: NodeRecord, bindings: Bindings): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of nodesOf(body['body'])) {
    const found = yieldedConst(statement);
    if (found === undefined) continue;
    const [name, wrapper, operand] = found;
    if (isMemoOperand(operand, bindings) && hoistsFromGenerator(operand, wrapper)) names.add(name);
  }
  return names;
}
