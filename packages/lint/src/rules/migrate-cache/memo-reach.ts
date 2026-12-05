import { isEmitted } from '../../kit/emitted-names.ts';
import { asNode, isRecord, parentOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreNames, enclosingFunction, localNameOf } from '../../kit/core-ops.ts';

export function programOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

function calledName(callee: NodeRecord): unknown {
  if (callee['type'] === 'Identifier') return callee['name'];
  if (callee['type'] !== 'MemberExpression') return undefined;
  const property = callee['property'] as NodeRecord | undefined;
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
  const args = outer['arguments'] as readonly NodeRecord[];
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
  const args = outer['arguments'] as readonly NodeRecord[];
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
  const args = outer['arguments'] as readonly NodeRecord[];
  return args.includes(call) && isCoreMember(callee, programOf(call), 'run');
}

export function isProvidedOp(call: NodeRecord): boolean {
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  if (outer?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
  const first = (outer['arguments'] as readonly unknown[])[0];
  return first === call && isCoreMember(callee, programOf(call), 'provide');
}

export function reachesRunner(call: NodeRecord): boolean {
  return reachesUse(call) || reachesRun(call);
}
