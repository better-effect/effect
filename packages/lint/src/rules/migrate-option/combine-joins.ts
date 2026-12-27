import { descendantNodes, enclosing, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { typeArgumentsOf } from '../../kit/type-flags.ts';
import { contextualTypeOf } from './bridges.ts';
import { clearFormOf, formOf } from './combine-declared.ts';
import { bodyType, FUNCTIONS, resultType } from './combine-place.ts';
import { checkerOf, typeOfNode } from './representation.ts';
import type { Representation, Scan } from './representation.ts';

interface Flow {
  readonly node: NodeRecord;
  readonly form: Representation;
  readonly reach: 'value' | 'held' | 'passed';
}

type Hop = (scan: Scan, flow: Flow, parent: NodeRecord) => Flow | boolean;

const ENDS: ReadonlySet<string> = new Set([
  'AssignmentPattern',
  'BinaryExpression',
  'BlockStatement',
  'ExportDefaultDeclaration',
  'ExportNamedDeclaration',
  'ExpressionStatement',
  'Program',
  'VariableDeclarator',
]);

const isFunction = (node: NodeRecord): boolean => FUNCTIONS.has(String(node['type']));

const onward: Hop = (_scan, flow, parent) => ({ ...flow, node: parent });

const held = (flow: Flow, node: NodeRecord): Flow => ({
  ...flow,
  node,
  reach: flow.reach === 'passed' ? 'passed' : 'held',
});

function branchHop(scan: Scan, flow: Flow, parent: NodeRecord): Flow | boolean {
  if (parent['test'] === flow.node) return true;
  const isAlike =
    flow.reach === 'value' && clearFormOf(scan, typeOfNode(scan, parent)) === flow.form;
  return isAlike ? { ...flow, node: parent } : false;
}

function elementsFit(scan: Scan, flow: Flow, list: NodeRecord): boolean {
  const checker = checkerOf(scan);
  const type = typeOfNode(scan, list);
  if (checker === undefined || type === undefined || flow.reach !== 'value') return false;
  const elements = typeArgumentsOf(checker, type);
  return elements.length > 0 && elements.every((part) => clearFormOf(scan, part) === flow.form);
}

function listHop(scan: Scan, flow: Flow, list: NodeRecord): Flow | boolean {
  const elements = list['elements'];
  const isAlone = Array.isArray(elements) && elements.length === 1;
  return isAlone || elementsFit(scan, flow, list) ? held(flow, list) : false;
}

function propertyHop(_scan: Scan, flow: Flow, property: NodeRecord): Flow | boolean {
  const owner = parentOf(property);
  return owner === undefined ? false : held(flow, owner);
}

function returnsOf(fn: NodeRecord): number {
  return descendantNodes(fn).filter(
    (node) => node['type'] === 'ReturnStatement' && enclosing(node, isFunction) === fn,
  ).length;
}

function returnsFit(scan: Scan, flow: Flow, fn: NodeRecord): boolean {
  if (flow.reach !== 'value') return returnsOf(fn) <= 1;
  const type = typeOfNode(scan, fn);
  const result = type === undefined ? undefined : resultType(scan, type);
  return clearFormOf(scan, bodyType(scan, fn, result)) === flow.form;
}

function functionHop(scan: Scan, flow: Flow, fn: NodeRecord): Flow | boolean {
  if (isRecord(fn['returnType'])) return true;
  return returnsFit(scan, flow, fn) ? held(flow, fn) : false;
}

function returnHop(scan: Scan, flow: Flow, statement: NodeRecord): Flow | boolean {
  const fn = enclosing(statement, isFunction);
  return fn === undefined ? false : functionHop(scan, flow, fn);
}

function callHop(_scan: Scan, flow: Flow, call: NodeRecord): Flow | boolean {
  const isAlone = nodesOf(call['arguments']).length <= 1;
  const mayJoin = flow.reach === 'passed' && !isAlone;
  return mayJoin ? false : { ...flow, node: call, reach: 'passed' };
}

function classHop(_scan: Scan, _flow: Flow, member: NodeRecord): boolean {
  const body = parentOf(member);
  const owner = body === undefined ? undefined : parentOf(body);
  if (owner === undefined || isRecord(owner['superClass'])) return false;
  return nodesOf(owner['implements']).length === 0;
}

const HOPS: ReadonlyMap<string, Hop> = new Map<string, Hop>([
  ['ArrayExpression', listHop],
  ['ArrowFunctionExpression', functionHop],
  ['AwaitExpression', onward],
  ['CallExpression', callHop],
  ['ConditionalExpression', branchHop],
  ['LogicalExpression', (_scan, flow) => flow.reach === 'value'],
  ['MethodDefinition', classHop],
  ['NewExpression', callHop],
  ['Property', propertyHop],
  ['PropertyDefinition', classHop],
  ['ReturnStatement', returnHop],
  ['SequenceExpression', onward],
  ['TSNonNullExpression', onward],
  ['TSSatisfiesExpression', onward],
  [
    'YieldExpression',
    (_scan, flow, parent) => parent['delegate'] === true && { ...flow, node: parent },
  ],
]);

function follows(scan: Scan, flow: Flow): boolean {
  const parent = parentOf(flow.node);
  if (parent === undefined) return true;
  const type = String(parent['type']);
  if (ENDS.has(type)) return true;
  const next = HOPS.get(type)?.(scan, flow, parent) ?? false;
  return typeof next === 'boolean' ? next : follows(scan, next);
}

export function fitsJoins(scan: Scan, call: NodeRecord, form: Representation): boolean {
  const instance = formOf(scan, contextualTypeOf(scan, call));
  if (instance !== undefined && instance !== form) return false;
  return follows(scan, { node: call, form, reach: 'value' });
}
