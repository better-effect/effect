import { asNode, enclosing, identifierName, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreExportOf, isFunctionNode } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { declaredBy, resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { isCallNode, listOf } from '../../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

const SINGLE_HANDLER_MEMBERS: ReadonlySet<string> = new Set(['catchAll', 'catch', 'catchTag']);

const HANDLER_MAP_MEMBER = 'catchTags';

const TAGGED_MEMBER = 'catchTag';

const MIN_TAGGED_ARGUMENTS = 2;

const MAX_UNTAGGED_ARGUMENTS = 2;

const CORE_HANDLER_EXPORT = 'orElse';

function catchMember(call: unknown, last: NodeRecord, bindings: Bindings): string | undefined {
  if (!isCallNode(call) || call.arguments.at(-1) !== last) return undefined;
  const used = resolveEffectMember(asNode(call.callee), bindings);
  if (used?.module !== 'Effect') return undefined;
  const count = call.arguments.length;
  const fits =
    used.member === TAGGED_MEMBER ? count >= MIN_TAGGED_ARGUMENTS : count <= MAX_UNTAGGED_ARGUMENTS;
  return fits ? used.member : undefined;
}

function isCatchHandler(fn: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(fn);
  if (parent?.['type'] === 'Property' && parent['value'] === fn) {
    const handlers = parentOf(parent);
    if (handlers?.['type'] !== 'ObjectExpression') return false;
    return catchMember(parentOf(handlers), handlers, bindings) === HANDLER_MAP_MEMBER;
  }
  const member = catchMember(parent, fn, bindings);
  return member !== undefined && SINGLE_HANDLER_MEMBERS.has(member);
}

function handlerOf(object: unknown): NodeRecord | undefined {
  const name = identifierName(object);
  if (name === undefined || !isRecord(object)) return undefined;
  const owner = enclosing(object, (ancestor) => declaredBy(ancestor).has(name));
  if (owner === undefined || !isFunctionNode(owner)) return undefined;
  const first = listOf(owner['params'])[0];
  if (!isRecord(first) || identifierName(first) !== name) return undefined;
  return isRecord(first['typeAnnotation']) ? undefined : owner;
}

function isOrElseHandler(fn: NodeRecord, names: CoreNames): boolean {
  const call = parentOf(fn);
  if (!isCallNode(call) || call.arguments.at(-1) !== fn) return false;
  return coreExportOf(call.callee, names) === CORE_HANDLER_EXPORT;
}

function isCalledWithOrElseError(fn: NodeRecord, names: CoreNames): boolean {
  const call = parentOf(fn);
  if (!isCallNode(call) || call.callee !== fn || call.arguments.length !== 1) return false;
  const outer = handlerOf(call.arguments[0]);
  return outer !== undefined && isOrElseHandler(outer, names);
}

export function isCatchHandlerParam(
  object: NodeRecord,
  bindings: Bindings,
  names: CoreNames,
): boolean {
  const fn = handlerOf(object);
  if (fn === undefined) return false;
  return isCatchHandler(fn, bindings) || isCalledWithOrElseError(fn, names);
}
