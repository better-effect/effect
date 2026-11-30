import { isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreExportOf, isFunctionNode } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { literalOf } from './shapes.ts';

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=']);
const FAILURE_KIND = 'failure';

function keyName(member: NodeRecord): string | undefined {
  const property = member['property'];
  if (!isRecord(property)) return undefined;
  if (member['computed'] === true) {
    return property['type'] === 'Literal' && typeof property['value'] === 'string'
      ? property['value']
      : undefined;
  }
  return property['type'] === 'Identifier' ? String(property['name']) : undefined;
}

/** True for `<name>.kind`. */
function isKindOf(node: unknown, name: string): boolean {
  if (!isRecord(node) || node['type'] !== 'MemberExpression') return false;
  const object = node['object'];
  return (
    isRecord(object) &&
    object['type'] === 'Identifier' &&
    object['name'] === name &&
    keyName(node) === 'kind'
  );
}

/** True when `test` holds only if `<name>.kind === 'failure'` (a `&&` chain counts). */
function isFailureTest(test: unknown, name: string): boolean {
  if (!isRecord(test)) return false;
  if (test['type'] === 'LogicalExpression' && test['operator'] === '&&') {
    return isFailureTest(test['left'], name) || isFailureTest(test['right'], name);
  }
  if (test['type'] !== 'BinaryExpression') return false;
  if (test['operator'] !== '===' && test['operator'] !== '==') return false;
  const { left, right } = test;
  return (
    (isKindOf(left, name) && literalOf(right) === FAILURE_KIND) ||
    (isKindOf(right, name) && literalOf(left) === FAILURE_KIND)
  );
}

/** True when `node` sits in a branch that runs only when `<name>.kind === 'failure'`, inside the same function. */
function inFailureBranch(node: NodeRecord, name: string): boolean {
  let child = node;
  let ancestor = parentOf(child);
  while (ancestor !== undefined && !isFunctionNode(ancestor)) {
    const type = ancestor['type'];
    if (
      (type === 'IfStatement' || type === 'ConditionalExpression') &&
      ancestor['consequent'] === child &&
      isFailureTest(ancestor['test'], name)
    ) {
      return true;
    }
    if (
      type === 'LogicalExpression' &&
      ancestor['operator'] === '&&' &&
      ancestor['right'] === child &&
      isFailureTest(ancestor['left'], name)
    ) {
      return true;
    }
    if (type === 'SwitchCase' && ancestor['test'] !== child) {
      const owner = parentOf(ancestor);
      if (
        owner?.['type'] === 'SwitchStatement' &&
        isKindOf(owner['discriminant'], name) &&
        literalOf(ancestor['test']) === FAILURE_KIND
      ) {
        return true;
      }
    }
    child = ancestor;
    ancestor = parentOf(child);
  }
  return false;
}

/** True when `fn` is a handler value in the object passed as second argument to core `recover`. */
function isRecoverHandler(fn: NodeRecord, names: CoreNames): boolean {
  const property = parentOf(fn);
  if (property?.['type'] !== 'Property' || property['value'] !== fn) return false;
  const handlers = parentOf(property);
  if (handlers?.['type'] !== 'ObjectExpression') return false;
  const call = parentOf(handlers);
  if (call?.['type'] !== 'CallExpression') return false;
  const args = call['arguments'];
  return (
    Array.isArray(args) &&
    (args as readonly unknown[])[1] === handlers &&
    coreExportOf(call['callee'], names) === 'recover'
  );
}

/** True when identifier `name` read at `node` is the first parameter of a `recover` handler. */
function isHandlerParam(node: NodeRecord, name: string, names: CoreNames): boolean {
  let ancestor = parentOf(node);
  while (ancestor !== undefined) {
    if (isFunctionNode(ancestor)) {
      const params: readonly unknown[] = Array.isArray(ancestor['params'])
        ? (ancestor['params'] as readonly unknown[])
        : [];
      const index = params.findIndex((param) => isRecord(param) && param['name'] === name);
      if (index === 0) return isRecoverHandler(ancestor, names);
      if (index > 0) return false;
    }
    ancestor = parentOf(ancestor);
  }
  return false;
}

/** True when `object` is certain to be a failure value: a `recover` handler parameter or `<value>.error` in a `kind === 'failure'` branch. */
function isFailureValue(object: unknown, names: CoreNames): boolean {
  if (!isRecord(object)) return false;
  if (object['type'] === 'Identifier') return isHandlerParam(object, String(object['name']), names);
  if (object['type'] !== 'MemberExpression' || keyName(object) !== 'error') return false;
  const owner = object['object'];
  return (
    isRecord(owner) &&
    owner['type'] === 'Identifier' &&
    inFailureBranch(object, String(owner['name']))
  );
}

/** True when the `_tag` read is compared with a string literal or is the discriminant of a `switch`. */
function isComparedRead(member: NodeRecord): boolean {
  const chain = parentOf(member);
  const wrapped = chain?.['type'] === 'ChainExpression';
  const parent = wrapped ? parentOf(chain) : chain;
  const self = wrapped ? chain : member;
  if (parent === undefined) return false;
  if (parent['type'] === 'SwitchStatement') return parent['discriminant'] === self;
  if (parent['type'] !== 'BinaryExpression' || !COMPARISONS.has(String(parent['operator']))) {
    return false;
  }
  return literalOf(parent['left'] === self ? parent['right'] : parent['left']) !== undefined;
}

/** Shapes A and B: a `_tag` comparison or switch on a value that is certain to be a failure. */
export function isCertainFailureRead(member: NodeRecord, names: CoreNames): boolean {
  return isComparedRead(member) && isFailureValue(member['object'], names);
}

/** Shape C: the class extends `Error` or core `Tagged('X')` (with or without the trailing call). */
export function isErrorOrTaggedClass(cls: NodeRecord | undefined, names: CoreNames): boolean {
  const base = cls?.['superClass'];
  if (!isRecord(base)) return false;
  if (base['type'] === 'Identifier') return base['name'] === 'Error';
  if (base['type'] !== 'CallExpression') return false;
  const callee = base['callee'];
  if (coreExportOf(callee, names) === 'Tagged') return true;
  return isRecord(callee) && coreExportOf(callee['callee'], names) === 'Tagged';
}
