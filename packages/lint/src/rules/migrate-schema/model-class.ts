import { asNode, enclosing, isRecord, nameOrValueOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { Bindings } from './model.ts';

const MODEL_BARREL = 'unstable/schema';
const MODEL_MODULE = 'unstable/schema/Model';

function resolvesTo(node: NodeRecord, module: string, member: string, bindings: Bindings): boolean {
  const used = resolveEffectMember(asNode(node), bindings);
  return used?.module === module && used.member === member;
}

export function isModelClass(node: NodeRecord, bindings: Bindings): boolean {
  if (resolvesTo(node, MODEL_MODULE, 'Class', bindings)) return true;
  const object = node['object'];
  return (
    node['type'] === 'MemberExpression' &&
    node['computed'] !== true &&
    nameOrValueOf(node['property']) === 'Class' &&
    isRecord(object) &&
    object['type'] === 'Identifier' &&
    resolvesTo(object, MODEL_BARREL, 'Model', bindings)
  );
}

function isModelClassCall(node: NodeRecord, bindings: Bindings): boolean {
  let callee: unknown = node;
  while (isRecord(callee) && callee['type'] === 'CallExpression') callee = callee['callee'];
  return callee !== node && isRecord(callee) && isModelClass(callee, bindings);
}

export function isInsideModelClass(node: NodeRecord, bindings: Bindings): boolean {
  return enclosing(node, (ancestor) => isModelClassCall(ancestor, bindings)) !== undefined;
}
