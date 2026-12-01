import { isRecord, literalOf, parentOf, rangeOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { coreExportOf, isFunctionNode } from './core-ops.ts';
import type { CoreNames } from './core-ops.ts';

/** The discriminant key this rule hunts. */
const UNDERSCORE_TAG = '_tag';

/** True for a key node that spells `_tag`: a plain identifier, a string literal or a placeholder-free template. */
export function isTagKey(key: unknown, computed: unknown): boolean {
  if (!isRecord(key)) return false;
  if (key['type'] === 'Identifier') return computed !== true && key['name'] === UNDERSCORE_TAG;
  return stringTextOf(key) === UNDERSCORE_TAG;
}

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=']);
const FAILURE_KIND = 'failure';

/** The key a member access reads: `r.kind`, `r['kind']` and `` r[`kind`] `` all read `kind`; any other computed key is unknown. */
export function keyName(member: NodeRecord): string | undefined {
  const property = member['property'];
  if (!isRecord(property)) return undefined;
  if (member['computed'] === true) return stringTextOf(property);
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
  return (
    isKindComparison(test['left'], test['right'], name) ||
    isKindComparison(test['right'], test['left'], name)
  );
}

/** True for `<name>.kind` against the failure literal (one operand order). */
function isKindComparison(kind: unknown, literal: unknown, name: string): boolean {
  return isKindOf(kind, name) && literalOf(literal) === FAILURE_KIND;
}

/** True when `ancestor` runs `child` only if `holds` accepts its guard (if / ternary consequent, right side of `&&`). */
function guardsBranch(
  ancestor: NodeRecord,
  child: NodeRecord,
  holds: (test: unknown) => boolean,
): boolean {
  const type = ancestor['type'];
  if (type === 'IfStatement' || type === 'ConditionalExpression') {
    return ancestor['consequent'] === child && holds(ancestor['test']);
  }
  return (
    type === 'LogicalExpression' &&
    ancestor['operator'] === '&&' &&
    ancestor['right'] === child &&
    holds(ancestor['left'])
  );
}

/** True when `node` sits in a branch (if, ternary, right side of `&&`) of its own function that runs only when `holds(test)`. */
export function inGuardedBranch(node: NodeRecord, holds: (test: unknown) => boolean): boolean {
  let child = node;
  let ancestor = parentOf(child);
  while (ancestor !== undefined && !isFunctionNode(ancestor)) {
    if (guardsBranch(ancestor, child, holds)) return true;
    child = ancestor;
    ancestor = parentOf(child);
  }
  return false;
}

/** True when `node` sits in a `case 'failure':` of `switch (<name>.kind)`, inside the same function. */
function inFailureCase(node: NodeRecord, name: string): boolean {
  let child = node;
  let ancestor = parentOf(child);
  while (ancestor !== undefined && !isFunctionNode(ancestor)) {
    if (ancestor['type'] === 'SwitchCase' && ancestor['test'] !== child) {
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

/** True when `node` sits in a branch that runs only when `<name>.kind === 'failure'`, inside the same function. */
function inFailureBranch(node: NodeRecord, name: string): boolean {
  return inGuardedBranch(node, (test) => isFailureTest(test, name)) || inFailureCase(node, name);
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
export function isFailureValue(object: unknown, names: CoreNames): boolean {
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
export function isComparedRead(member: NodeRecord): boolean {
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

function isNamedErrorName(name: string | undefined): boolean {
  return name === 'NamedError' || name === 'Tagged';
}

/** Shape C: the class extends `Error` or core `NamedError('X')` (or its old name `Tagged`) (with or without the trailing call). */
export function isErrorOrTaggedClass(cls: NodeRecord | undefined, names: CoreNames): boolean {
  const base = cls?.['superClass'];
  if (!isRecord(base)) return false;
  if (base['type'] === 'Identifier') return base['name'] === 'Error';
  if (base['type'] !== 'CallExpression') return false;
  const callee = base['callee'];
  if (isNamedErrorName(coreExportOf(callee, names))) return true;
  return isRecord(callee) && isNamedErrorName(coreExportOf(callee['callee'], names));
}

/** Offsets and text that rename the `_tag` key of a member access to `name`, keeping everything before the key. */
export function renameTagRead(
  sourceText: string,
  member: NodeRecord,
  property: NodeRecord,
): readonly [number, number, string] {
  if (member['computed'] !== true) {
    const [start, end] = rangeOf(property);
    return [start, end, 'name'];
  }
  const object = member['object'];
  const [, objectEnd] = isRecord(object) ? rangeOf(object) : rangeOf(member);
  const [, end] = rangeOf(member);
  const tail = sourceText.slice(objectEnd, end);
  const match = /(\?\.?)\[\s*['"`]_tag['"`]\s*\]$/.exec(tail);
  const prefix = match === null ? '' : tail.slice(0, match.index);
  return [objectEnd, end, `${prefix}${member['optional'] === true ? '?.' : '.'}name`];
}
