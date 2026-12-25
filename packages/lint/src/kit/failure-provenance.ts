import type { SourceCode, Variable } from '@oxlint/plugins';
import { isRecord, literalOf, parentOf, rangeOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { coreExportOf, isFunctionNode } from './core-ops.ts';
import type { CoreNames } from './core-ops.ts';
import { listOf, referenceTo, scopeAt } from './node-guards.ts';

const UNDERSCORE_TAG = '_tag';

export function isTagKey(key: unknown, computed: unknown): boolean {
  if (!isRecord(key)) return false;
  if (key['type'] === 'Identifier') return computed !== true && key['name'] === UNDERSCORE_TAG;
  return stringTextOf(key) === UNDERSCORE_TAG;
}

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=']);
const FAILURE_KIND = 'failure';

export function keyName(member: NodeRecord): string | undefined {
  const property = member['property'];
  if (!isRecord(property)) return undefined;
  if (member['computed'] === true) return stringTextOf(property);
  return property['type'] === 'Identifier' ? String(property['name']) : undefined;
}

export function bindingOf(sourceCode: SourceCode, node: unknown): Variable | undefined {
  if (!isRecord(node) || node['type'] !== 'Identifier') return undefined;
  return referenceTo(node, scopeAt(sourceCode, node))?.resolved ?? undefined;
}

type IsOwner = (node: unknown) => boolean;

function isKindOf(node: unknown, isOwner: IsOwner): boolean {
  if (!isRecord(node) || node['type'] !== 'MemberExpression') return false;
  return isOwner(node['object']) && keyName(node) === 'kind';
}

function isFailureTest(test: unknown, isOwner: IsOwner): boolean {
  if (!isRecord(test)) return false;
  if (test['type'] === 'LogicalExpression' && test['operator'] === '&&') {
    return isFailureTest(test['left'], isOwner) || isFailureTest(test['right'], isOwner);
  }
  if (test['type'] !== 'BinaryExpression') return false;
  if (test['operator'] !== '===' && test['operator'] !== '==') return false;
  return (
    isKindComparison(test['left'], test['right'], isOwner) ||
    isKindComparison(test['right'], test['left'], isOwner)
  );
}

function isKindComparison(kind: unknown, literal: unknown, isOwner: IsOwner): boolean {
  return isKindOf(kind, isOwner) && literalOf(literal) === FAILURE_KIND;
}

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

function inFailureCase(node: NodeRecord, isOwner: IsOwner): boolean {
  let child = node;
  let ancestor = parentOf(child);
  while (ancestor !== undefined && !isFunctionNode(ancestor)) {
    if (ancestor['type'] === 'SwitchCase' && ancestor['test'] !== child) {
      const owner = parentOf(ancestor);
      if (
        owner?.['type'] === 'SwitchStatement' &&
        isKindOf(owner['discriminant'], isOwner) &&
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

function inFailureBranch(node: NodeRecord, isOwner: IsOwner): boolean {
  return (
    inGuardedBranch(node, (test) => isFailureTest(test, isOwner)) || inFailureCase(node, isOwner)
  );
}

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
    listOf(args)[1] === handlers &&
    coreExportOf(call['callee'], names) === 'recover'
  );
}

function isFirstRecoverParam(fn: unknown, name: string | undefined, names: CoreNames): boolean {
  if (!isRecord(fn) || !isFunctionNode(fn)) return false;
  const first = listOf(fn['params'])[0];
  return isRecord(first) && first['name'] === name && isRecoverHandler(fn, names);
}

function isHandlerParam(node: NodeRecord, names: CoreNames, sourceCode: SourceCode): boolean {
  const variable = bindingOf(sourceCode, node);
  const [definition, ...others] = variable?.defs ?? [];
  if (definition?.type !== 'Parameter' || others.length > 0) return false;
  return isFirstRecoverParam(definition.node, variable?.name, names);
}

export function isFailureValue(object: unknown, names: CoreNames, sourceCode: SourceCode): boolean {
  if (!isRecord(object)) return false;
  if (object['type'] === 'Identifier') return isHandlerParam(object, names, sourceCode);
  if (object['type'] !== 'MemberExpression' || keyName(object) !== 'error') return false;
  const variable = bindingOf(sourceCode, object['object']);
  return (
    variable !== undefined &&
    inFailureBranch(object, (owner) => bindingOf(sourceCode, owner) === variable)
  );
}

export type ComparedRead = 'comparison' | 'switch';

function comparesLiteral(parent: NodeRecord, self: NodeRecord): boolean {
  if (parent['type'] !== 'BinaryExpression' || !COMPARISONS.has(String(parent['operator']))) {
    return false;
  }
  return literalOf(parent['left'] === self ? parent['right'] : parent['left']) !== undefined;
}

export function comparedReadOf(member: NodeRecord): ComparedRead | undefined {
  const chain = parentOf(member);
  const wrapped = chain?.['type'] === 'ChainExpression';
  const parent = wrapped ? parentOf(chain) : chain;
  const self = wrapped ? chain : member;
  if (parent === undefined) return undefined;
  if (parent['type'] === 'SwitchStatement' && parent['discriminant'] === self) return 'switch';
  return comparesLiteral(parent, self) ? 'comparison' : undefined;
}

export function isComparedRead(member: NodeRecord): boolean {
  return comparedReadOf(member) !== undefined;
}

export function isCertainFailureRead(
  member: NodeRecord,
  names: CoreNames,
  sourceCode: SourceCode,
): boolean {
  return isComparedRead(member) && isFailureValue(member['object'], names, sourceCode);
}

function isNamedErrorName(name: string | undefined): boolean {
  return name === 'NamedError' || name === 'Tagged';
}

export function isErrorOrTaggedClass(cls: NodeRecord | undefined, names: CoreNames): boolean {
  const base = cls?.['superClass'];
  if (!isRecord(base)) return false;
  if (base['type'] === 'Identifier') return base['name'] === 'Error';
  if (base['type'] !== 'CallExpression') return false;
  const callee = base['callee'];
  if (isNamedErrorName(coreExportOf(callee, names))) return true;
  return isRecord(callee) && isNamedErrorName(coreExportOf(callee['callee'], names));
}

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
