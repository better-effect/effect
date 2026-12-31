import type { Context } from '@oxlint/plugins';
import { isRecord, nameOrValueOf, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { cliCallOf, cliMemberOf, isCommandCall } from './bindings.ts';
import type { CliBindings } from './bindings.ts';

export type Operand =
  | { readonly node: NodeRecord; readonly uncertain?: undefined }
  | { readonly uncertain: NodeRecord };

export interface Children {
  readonly callee: NodeRecord;
  readonly nodes: readonly NodeRecord[];
}

export interface CommandChain {
  make?: NodeRecord;
  description?: string;
  alias?: string;
  children?: Children;
  failure?: NodeRecord;
}

interface Reader {
  readonly context: Context;
  readonly bindings: CliBindings;
  readonly chain: CommandChain;
}

const STEPS: ReadonlySet<string> = new Set(['withDescription', 'withAlias', 'withSubcommands']);

const SPINE: ReadonlyMap<string, string> = new Map([
  ['CallExpression', 'callee'],
  ['MemberExpression', 'object'],
  ['TSNonNullExpression', 'expression'],
]);

function optionalNodes(expression: NodeRecord): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  let current: unknown = expression;
  while (isRecord(current)) {
    if (current['optional'] === true) found.push(current);
    const key = SPINE.get(String(current['type']));
    current = key === undefined ? undefined : current[key];
  }
  return found;
}

function reportedOptional(node: NodeRecord): NodeRecord {
  const parent = parentOf(node);
  return parent?.['type'] === 'CallExpression' && parent['callee'] === node ? parent : node;
}

function isMakePart(context: Context, bindings: CliBindings, node: NodeRecord): boolean {
  if (node['type'] === 'CallExpression') return isCommandCall(context, bindings, node, 'make');
  const member = cliMemberOf(context, bindings, node);
  return member?.module === 'Command' && member.member === 'make';
}

export function operandOf(context: Context, bindings: CliBindings, node: NodeRecord): Operand {
  const inner = node['expression'];
  if (!isRecord(inner)) return { node };
  if (node['type'] === 'ParenthesizedExpression') return operandOf(context, bindings, inner);
  if (node['type'] !== 'ChainExpression') return { node };
  const optional = optionalNodes(inner);
  const unsure = optional.findLast((part) => !isMakePart(context, bindings, part));
  return unsure === undefined ? { node: inner } : { uncertain: reportedOptional(unsure) };
}

export function pipeTarget(call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  if (call['type'] !== 'CallExpression' || !isRecord(callee)) return undefined;
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  if (nameOrValueOf(callee['property']) !== 'pipe') return undefined;
  return isRecord(callee['object']) ? callee['object'] : undefined;
}

function stringLiteral(node: NodeRecord): string | undefined {
  return node['type'] === 'Literal' && typeof node['value'] === 'string'
    ? node['value']
    : undefined;
}

function childFailure(array: NodeRecord, elements: readonly unknown[]): NodeRecord | undefined {
  if (elements.length === 0 || !elements.every(isRecord)) return array;
  return nodesOf(elements).find((element) => element['type'] === 'SpreadElement');
}

function readChildren(reader: Reader, callee: NodeRecord, array: NodeRecord): void {
  if (reader.chain.children !== undefined) {
    reader.chain.failure = callee;
    return;
  }
  const elements = array['elements'];
  if (array['type'] !== 'ArrayExpression' || !Array.isArray(elements)) {
    reader.chain.failure = array;
    return;
  }
  const failure = childFailure(array, Array.from(elements));
  if (failure === undefined) reader.chain.children = { callee, nodes: nodesOf(elements) };
  else reader.chain.failure = failure;
}

function readText(
  reader: Reader,
  key: 'description' | 'alias',
  callee: NodeRecord,
  value: NodeRecord,
): void {
  const text = stringLiteral(value);
  if (reader.chain[key] !== undefined) reader.chain.failure = callee;
  else if (text === undefined) reader.chain.failure = value;
  else reader.chain[key] = text;
}

function applyStep(reader: Reader, call: NodeRecord, member: string, value: NodeRecord): void {
  const callee = call['callee'];
  if (!isRecord(callee) || reader.chain.failure !== undefined) return;
  if (member === 'withSubcommands') readChildren(reader, callee, value);
  else readText(reader, member === 'withAlias' ? 'alias' : 'description', callee, value);
}

function stepName(reader: Reader, call: NodeRecord): string | undefined {
  const member = cliCallOf(reader.context, reader.bindings, call);
  return member?.module === 'Command' && STEPS.has(member.member) ? member.member : undefined;
}

function readStep(reader: Reader, step: NodeRecord): void {
  const operand = operandOf(reader.context, reader.bindings, step);
  if (operand.uncertain !== undefined) {
    reader.chain.failure ??= operand.uncertain;
    return;
  }
  const name = stepName(reader, operand.node);
  const args = nodesOf(operand.node['arguments']);
  const value = args[0];
  if (name !== undefined && value !== undefined && args.length === 1) {
    applyStep(reader, operand.node, name, value);
    return;
  }
  const callee = operand.node['callee'];
  reader.chain.failure ??= name !== undefined && isRecord(callee) ? callee : operand.node;
}

function readDataFirst(reader: Reader, call: NodeRecord, name: string): void {
  const args = nodesOf(call['arguments']);
  const [target, value] = args;
  if (target === undefined || value === undefined || args.length !== 2) {
    reader.chain.failure = isRecord(call['callee']) ? call['callee'] : call;
    return;
  }
  readExpression(reader, target);
  applyStep(reader, call, name, value);
}

function readCall(reader: Reader, call: NodeRecord): void {
  if (isCommandCall(reader.context, reader.bindings, call, 'make')) {
    reader.chain.make = call;
    return;
  }
  const target = pipeTarget(call);
  if (target !== undefined) {
    readExpression(reader, target);
    for (const step of nodesOf(call['arguments'])) readStep(reader, step);
    return;
  }
  const name = stepName(reader, call);
  if (name === undefined) reader.chain.failure = call;
  else readDataFirst(reader, call, name);
}

function readExpression(reader: Reader, expression: NodeRecord): void {
  const operand = operandOf(reader.context, reader.bindings, expression);
  if (operand.uncertain === undefined) readCall(reader, operand.node);
  else reader.chain.failure = operand.uncertain;
}

export function commandChainOf(
  context: Context,
  bindings: CliBindings,
  init: NodeRecord,
): CommandChain {
  const chain: CommandChain = {};
  readExpression({ context, bindings, chain }, init);
  return chain;
}
