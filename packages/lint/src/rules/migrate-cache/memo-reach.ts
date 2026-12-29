import { isEmitted } from '../../kit/emitted-names.ts';
import {
  asNode,
  identifierName,
  isRecord,
  nodesOf,
  parentOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreNames, enclosingFunction, localNameOf } from '../../kit/core-ops.ts';
import { childOf, listOf, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import type { SourceCode } from '@oxlint/plugins';
import { coreCalleeOf } from '../../kit/core-callee.ts';
import { descendantsOf } from '../migrate-services/edits.ts';

export function programOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

function calledName(callee: NodeRecord): unknown {
  if (callee['type'] === 'Identifier') return callee['name'];
  if (callee['type'] !== 'MemberExpression') return undefined;
  const property = childOf(callee, 'property');
  return callee['computed'] === true ? stringTextOf(property) : property?.['name'];
}

function useNameAt(call: NodeRecord): string {
  return localNameOf(enclosingFunction(call), 'use');
}

function isUseCallee(callee: NodeRecord, call: NodeRecord): boolean {
  if (callee['type'] === 'Identifier') return callee['name'] === useNameAt(call);
  return calledName(callee) === 'use';
}

function isUseLike(callee: NodeRecord, call: NodeRecord): boolean {
  return isUseCallee(callee, call) || calledName(callee) === 'use';
}

function mayBeUse(name: unknown, call: NodeRecord): boolean {
  return name === 'use' || name === useNameAt(call);
}

function isUnresolvedUse(call: NodeRecord): boolean {
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  if (outer?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
  const property = callee['property'];
  return (
    callee['type'] === 'MemberExpression' &&
    callee['computed'] === true &&
    isRecord(property) &&
    property['type'] === 'Identifier' &&
    mayBeUse(property['name'], call)
  );
}

export function useWrapperOf(call: NodeRecord): NodeRecord | undefined {
  const outer = parentOf(call);
  if (outer?.['type'] !== 'CallExpression') return undefined;
  const args = nodesOf(outer['arguments']);
  const callee = outer['callee'];
  if (args.length !== 1 || args[0] !== call || !isRecord(callee)) return undefined;
  if (!isUseCallee(callee, call)) return undefined;
  const wrapper = parentOf(outer);
  return wrapper?.['type'] === 'AwaitExpression' ? wrapper : undefined;
}

function reachesUse(call: NodeRecord): boolean {
  if (isUnresolvedUse(call)) return true;
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  if (outer?.['type'] !== 'CallExpression' || !isRecord(callee) || !isUseLike(callee, call)) {
    return false;
  }
  const args = nodesOf(outer['arguments']);
  return args.includes(call) && useWrapperOf(call) === undefined;
}

function isCoreMember(
  callee: NodeRecord,
  program: NodeRecord | undefined,
  member: string,
): boolean {
  if (callee['type'] !== 'Identifier' || program === undefined) return false;
  const local = String(callee['name']);
  const names = coreNames(asNode(program));
  return names.get(local) === member || (!names.has(local) && isEmitted(local, member));
}

function reachesRun(call: NodeRecord): boolean {
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  if (outer?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
  const args = nodesOf(outer['arguments']);
  return args.includes(call) && isCoreMember(callee, programOf(call), 'run');
}

function capturingArrowOf(call: NodeRecord): NodeRecord | undefined {
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  const args = nodesOf(outer?.['arguments']);
  return outer?.['type'] === 'CallExpression' &&
    args[0] === call &&
    isRecord(callee) &&
    callee['type'] === 'ArrowFunctionExpression' &&
    callee['async'] !== true
    ? callee
    : undefined;
}

function isCoreCallee(sourceCode: SourceCode, callee: unknown, name: string): boolean {
  const resolved = coreCalleeOf(sourceCode)(callee);
  if (resolved === name) return true;
  if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
  const local = String(callee['name']);
  return (
    visibleVariable(scopeAt(sourceCode, callee), local) === undefined && isEmitted(local, name)
  );
}

function opBodyOf(body: NodeRecord, sourceCode: SourceCode): NodeRecord | undefined {
  if (body['type'] !== 'CallExpression') return undefined;
  const factory = body['callee'];
  const callback = nodesOf(body['arguments'])[0];
  if (
    !isRecord(factory) ||
    factory['type'] !== 'CallExpression' ||
    !isCoreCallee(sourceCode, factory['callee'], 'op') ||
    !isRecord(callback) ||
    (callback['type'] !== 'ArrowFunctionExpression' && callback['type'] !== 'FunctionExpression')
  ) {
    return undefined;
  }
  return callback;
}

function isUnchangedBinding(sourceCode: SourceCode, at: NodeRecord, name: string): boolean {
  const variable = visibleVariable(scopeAt(sourceCode, at), name);
  return variable?.defs.length === 1 && !variable.references.some((ref) => ref.isWrite());
}

function leavesEarly(callback: NodeRecord): boolean {
  const body = callback['body'];
  if (!isRecord(body) || body['type'] !== 'BlockStatement') return false;
  const last = nodesOf(body['body']).at(-1);
  return descendantsOf(body).some(
    (node) =>
      (node['type'] === 'ReturnStatement' || node['type'] === 'ThrowStatement') &&
      node !== last &&
      enclosingFunction(node) === callback,
  );
}

function finalValueOf(callback: NodeRecord): unknown {
  const body = callback['body'];
  if (!isRecord(body) || body['type'] !== 'BlockStatement') return body;
  const last = nodesOf(body['body']).at(-1);
  return last?.['type'] === 'ReturnStatement' ? last['argument'] : undefined;
}

function usedValueOf(sourceCode: SourceCode, body: NodeRecord): NodeRecord | undefined {
  if (leavesEarly(body)) return undefined;
  const use = localNameOf(body, 'use', '');
  const returned = finalValueOf(body);
  if (!isRecord(returned) || returned['type'] !== 'CallExpression') return undefined;
  const callee = returned['callee'];
  if (!isRecord(callee) || identifierName(callee) !== use) return undefined;
  if (!isUnchangedBinding(sourceCode, callee, use)) return undefined;
  const value = nodesOf(returned['arguments'])[0];
  return isRecord(value) && value['type'] === 'CallExpression' ? value : undefined;
}

function providesCapture(
  sourceCode: SourceCode,
  capture: NodeRecord,
  provide: NodeRecord,
): boolean {
  const args = nodesOf(provide['arguments']);
  const value = args[0];
  if (!isRecord(value) || value['type'] !== 'Identifier') return false;
  const name = String(value['name']);
  return (
    visibleVariable(scopeAt(sourceCode, value), name) ===
    visibleVariable(scopeAt(sourceCode, capture), String(capture['name']))
  );
}

function isCapturedProvidedOp(call: NodeRecord, sourceCode: SourceCode): boolean {
  const capture = capturingArrowOf(call);
  if (capture === undefined) return false;
  const params = nodesOf(capture['params']);
  const parameter = params[0];
  if (!isRecord(parameter) || parameter['type'] !== 'Identifier') return false;
  const body = capture['body'];
  const opBody = isRecord(body) ? opBodyOf(body, sourceCode) : undefined;
  if (opBody === undefined) return false;
  const used = usedValueOf(sourceCode, opBody);
  return (
    used !== undefined &&
    isUnchangedBinding(sourceCode, parameter, String(parameter['name'])) &&
    isCoreCallee(sourceCode, used['callee'], 'provide') &&
    providesCapture(sourceCode, parameter, used)
  );
}

export function isProvidedOp(call: NodeRecord, sourceCode: SourceCode): boolean {
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  if (outer?.['type'] === 'CallExpression' && isRecord(callee)) {
    const first = listOf(outer['arguments'])[0];
    if (first === call && isCoreMember(callee, programOf(call), 'provide')) return true;
  }
  return isCapturedProvidedOp(call, sourceCode);
}

export function reachesRunner(call: NodeRecord): boolean {
  return reachesUse(call) || reachesRun(call);
}
