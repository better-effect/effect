import type { Context, Variable } from '@oxlint/plugins';
import { entityPath, identifierName, isRecord, parentOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { KindFilter } from './guard.ts';
import { rootVariableOf, touchesBefore, variableOf } from './related-names.ts';

export interface Subject {
  readonly context: Context;
  readonly root: Variable;
  readonly path: string;
}

export interface Fact extends KindFilter {
  readonly anchor: NodeRecord;
}

export type Facts = readonly Fact[] | undefined;

export const NO_FACTS: readonly Fact[] = Object.freeze([]);

export function touches({ context, root }: Subject, nodes: readonly NodeRecord[]): boolean {
  return touchesBefore(context, nodes, root, Number.POSITIVE_INFINITY);
}

export function merged(all: readonly Facts[]): Facts {
  const known = all.flatMap((facts) => (facts === undefined ? [] : [facts]));
  return known.length === all.length ? known.flat() : undefined;
}

function kindOwner(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'MemberExpression' || node['computed'] === true) {
    return undefined;
  }
  const object = node['object'];
  return identifierName(node['property']) === 'kind' && isRecord(object) ? object : undefined;
}

export function anchorOf({ context, root, path }: Subject, node: unknown): NodeRecord | undefined {
  const owner = kindOwner(node);
  if (owner === undefined || entityPath(owner) !== path) return undefined;
  return rootVariableOf(context, owner) === root ? owner : undefined;
}

function comparisonFacts(subject: Subject, test: NodeRecord, truth: boolean): Facts {
  const operator = test['operator'];
  if (operator !== '===' && operator !== '!==') return undefined;
  const anchor = anchorOf(subject, test['left']);
  const literal = stringTextOf(test['right']);
  if (anchor === undefined || literal === undefined) return undefined;
  return [{ anchor, literals: [literal], keeps: (operator === '===') === truth }];
}

function isUntypedName(node: unknown): boolean {
  return isRecord(node) && identifierName(node) !== undefined && !isRecord(node['typeAnnotation']);
}

function isNeverWritten({ references }: Variable): boolean {
  return references.every((reference) => !reference.isWrite() || reference.init);
}

function storedValue({ context, root, path }: Subject, name: NodeRecord): NodeRecord | undefined {
  if (path !== root.name || !isNeverWritten(root)) return undefined;
  const definition: unknown = variableOf(context, name)?.defs[0]?.node;
  if (!isRecord(definition) || parentOf(definition)?.['kind'] !== 'const') return undefined;
  const init = definition['init'];
  return isUntypedName(definition['id']) && isRecord(init) ? init : undefined;
}

function logicalFacts(subject: Subject, test: NodeRecord, truth: boolean): Facts {
  const operator = test['operator'];
  const both = (operator === '&&' && truth) || (operator === '||' && !truth);
  return both
    ? merged([testFacts(subject, test['left'], truth), testFacts(subject, test['right'], truth)])
    : undefined;
}

function storedFacts(subject: Subject, test: NodeRecord, truth: boolean): Facts {
  const value = storedValue(subject, test);
  return value === undefined ? undefined : testFacts(subject, value, truth);
}

function directFacts(subject: Subject, test: NodeRecord, truth: boolean): Facts {
  switch (test['type']) {
    case 'UnaryExpression':
      return test['operator'] === '!' ? testFacts(subject, test['argument'], !truth) : undefined;
    case 'LogicalExpression':
      return logicalFacts(subject, test, truth);
    case 'BinaryExpression':
      return comparisonFacts(subject, test, truth);
    case 'Identifier':
      return storedFacts(subject, test, truth);
    default:
      return undefined;
  }
}

export function testFacts(subject: Subject, test: unknown, truth: boolean): Facts {
  if (!isRecord(test)) return undefined;
  if (!touches(subject, [test])) return NO_FACTS;
  return directFacts(subject, test, truth);
}
