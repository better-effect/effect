import type { Context } from '@oxlint/plugins';
import { asNode, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { cliCallOf, declaratorBoundTo } from './bindings.ts';
import type { CliBindings, CliMember } from './bindings.ts';
import { operandOf, pipeTarget } from './command-chain.ts';

export interface FlagModel {
  readonly key: string;
  readonly name: string;
  readonly type: 'string' | 'boolean' | 'enum' | 'positional';
  readonly valueType: string;
  readonly options?: string;
  readonly values?: readonly string[];
  readonly defaultText?: string;
  readonly description?: string;
  readonly alias?: string;
  readonly constructorCallee: NodeRecord;
  readonly module: CliMember['module'];
  readonly declaration?: NodeRecord;
}

export type FlagResult =
  | { readonly flag: FlagModel; readonly failure?: undefined }
  | { readonly failure: NodeRecord };

type ParsedFlag = Omit<FlagModel, 'key' | 'declaration'>;

type Parsed =
  | { readonly parsed: ParsedFlag; readonly failure?: undefined }
  | { readonly failure: NodeRecord };

interface Reader {
  readonly context: Context;
  readonly bindings: CliBindings;
}

const WRAPPERS: ReadonlySet<string> = new Set(['withDescription', 'withAlias', 'withDefault']);
const RESERVED_NAME = '__proto__';
const NEGATION = 'no-';

function textOf(reader: Reader, node: NodeRecord): string {
  return reader.context.sourceCode.getText(asNode(node));
}

function stringLiteral(node: NodeRecord | undefined): string | undefined {
  return node?.['type'] === 'Literal' && typeof node['value'] === 'string'
    ? node['value']
    : undefined;
}

function calleeOf(call: NodeRecord): NodeRecord {
  return isRecord(call['callee']) ? call['callee'] : call;
}

function arityFailure(call: NodeRecord, arity: number): NodeRecord | undefined {
  const args = nodesOf(call['arguments']);
  const spread = args.find((argument) => argument['type'] === 'SpreadElement');
  if (spread !== undefined) return spread;
  return args.length < arity ? calleeOf(call) : args[arity];
}

function literalFailure(array: NodeRecord): NodeRecord | undefined {
  const elements = array['elements'];
  if (array['type'] !== 'ArrayExpression' || !Array.isArray(elements)) return array;
  const values = nodesOf(elements);
  if (values.length === 0 || values.length !== elements.length) return array;
  return values.find((value) => stringLiteral(value) === undefined);
}

function literalFlag(reader: Reader, base: ParsedFlag, array: NodeRecord): Parsed {
  const failure = literalFailure(array);
  if (failure !== undefined) return { failure };
  const found = nodesOf(array['elements']);
  return {
    parsed: {
      ...base,
      type: 'enum',
      valueType: found.map((value) => textOf(reader, value)).join(' | '),
      values: found.map((value) => String(value['value'])),
      options: textOf(reader, array),
    },
  };
}

function baseType(member: CliMember): ParsedFlag['type'] | undefined {
  if (member.member === 'String') return member.module === 'Argument' ? 'positional' : 'string';
  if (member.module !== 'Flag') return undefined;
  if (member.member === 'Boolean') return 'boolean';
  return member.member === 'Literals' ? 'enum' : undefined;
}

function isRefusedName(type: ParsedFlag['type'], name: string): boolean {
  return name === RESERVED_NAME || (type === 'boolean' && name.startsWith(NEGATION));
}

function nameFailure(
  type: ParsedFlag['type'],
  call: NodeRecord,
  node: NodeRecord,
): NodeRecord | undefined {
  const name = stringLiteral(node);
  if (name === '') return node;
  return name === undefined || isRefusedName(type, name) ? calleeOf(call) : undefined;
}

function constructorFlag(reader: Reader, call: NodeRecord, member: CliMember): Parsed {
  const type = baseType(member);
  const callee = calleeOf(call);
  if (type === undefined) return { failure: callee };
  const arity = arityFailure(call, type === 'enum' ? 2 : 1);
  if (arity !== undefined) return { failure: arity };
  const [nameNode, array] = nodesOf(call['arguments']);
  if (nameNode === undefined) return { failure: callee };
  const refused = nameFailure(type, call, nameNode);
  if (refused !== undefined) return { failure: refused };
  const base: ParsedFlag = {
    module: member.module,
    name: stringLiteral(nameNode) ?? '',
    type,
    valueType: type === 'boolean' ? 'boolean' : 'string',
    constructorCallee: callee,
  };
  return array === undefined ? { parsed: base } : literalFlag(reader, base, array);
}

function isDefaultOfKind(flag: ParsedFlag, node: NodeRecord): boolean {
  if (node['type'] !== 'Literal') return false;
  const value = node['value'];
  if (flag.type === 'boolean') return typeof value === 'boolean';
  if (typeof value !== 'string') return false;
  return flag.values === undefined || flag.values.includes(value);
}

function withDefault(
  reader: Reader,
  flag: ParsedFlag,
  callee: NodeRecord,
  value: NodeRecord,
): Parsed {
  if (flag.defaultText !== undefined || !isDefaultOfKind(flag, value)) return { failure: callee };
  return { parsed: { ...flag, defaultText: textOf(reader, value) } };
}

function withText(
  flag: ParsedFlag,
  key: 'description' | 'alias',
  callee: NodeRecord,
  value: NodeRecord,
): Parsed {
  if (flag[key] !== undefined) return { failure: callee };
  const text = stringLiteral(value);
  return text === undefined ? { failure: value } : { parsed: { ...flag, [key]: text } };
}

function applyWrapper(
  reader: Reader,
  flag: ParsedFlag,
  call: NodeRecord,
  member: CliMember,
  value: NodeRecord,
): Parsed {
  const callee = calleeOf(call);
  if (member.module !== flag.module || !WRAPPERS.has(member.member)) return { failure: callee };
  if (member.member === 'withDefault') return withDefault(reader, flag, callee, value);
  if (member.member === 'withDescription') return withText(flag, 'description', callee, value);
  return flag.type === 'positional' ? { failure: callee } : withText(flag, 'alias', callee, value);
}

function pipeStep(reader: Reader, flag: ParsedFlag, step: NodeRecord): Parsed {
  const operand = operandOf(reader.context, reader.bindings, step);
  if (operand.uncertain !== undefined) return { failure: operand.uncertain };
  const member = cliCallOf(reader.context, reader.bindings, operand.node);
  if (member === undefined) return { failure: operand.node };
  const [value, extra] = nodesOf(operand.node['arguments']);
  if (value === undefined || extra !== undefined) return { failure: calleeOf(operand.node) };
  return applyWrapper(reader, flag, operand.node, member, value);
}

function pipedFlag(reader: Reader, call: NodeRecord, target: NodeRecord): Parsed {
  let result = readFlag(reader, target);
  for (const step of nodesOf(call['arguments'])) {
    if (result.failure !== undefined) return result;
    result = pipeStep(reader, result.parsed, step);
  }
  return result;
}

function dataFirstFlag(reader: Reader, call: NodeRecord, member: CliMember): Parsed {
  const arity = arityFailure(call, 2);
  if (arity !== undefined) return { failure: arity };
  const [target, value] = nodesOf(call['arguments']);
  if (target === undefined || value === undefined) return { failure: calleeOf(call) };
  const result = readFlag(reader, target);
  if (result.failure !== undefined) return result;
  return applyWrapper(reader, result.parsed, call, member, value);
}

function memberFlag(reader: Reader, call: NodeRecord, member: CliMember): Parsed {
  if (member.module === 'Command') return { failure: calleeOf(call) };
  return WRAPPERS.has(member.member)
    ? dataFirstFlag(reader, call, member)
    : constructorFlag(reader, call, member);
}

function readFlag(reader: Reader, expression: NodeRecord): Parsed {
  const operand = operandOf(reader.context, reader.bindings, expression);
  if (operand.uncertain !== undefined) return { failure: operand.uncertain };
  const call = operand.node;
  const member = cliCallOf(reader.context, reader.bindings, call);
  if (member !== undefined) return memberFlag(reader, call, member);
  const target = pipeTarget(call);
  return target === undefined ? { failure: call } : pipedFlag(reader, call, target);
}

function isPlainConst(declarator: NodeRecord): boolean {
  const declaration = parentOf(declarator);
  const id = declarator['id'];
  return (
    declaration?.['kind'] === 'const' &&
    nodesOf(declaration['declarations']).length === 1 &&
    parentOf(declaration)?.['type'] === 'Program' &&
    isRecord(id) &&
    !isRecord(id['typeAnnotation'])
  );
}

function modelOf(parsed: ParsedFlag, key: string, declaration?: NodeRecord): FlagResult {
  return { flag: { ...parsed, key, ...(declaration === undefined ? {} : { declaration }) } };
}

function declaredFlag(reader: Reader, reference: NodeRecord, key: string): FlagResult {
  const declarator = declaratorBoundTo(reader.context, reference);
  const init = declarator?.['init'];
  if (declarator === undefined || !isRecord(init)) return { failure: reference };
  const result = readFlag(reader, init);
  if (result.failure !== undefined) {
    return { failure: result.failure === init ? reference : result.failure };
  }
  return isPlainConst(declarator)
    ? modelOf(result.parsed, key, declarator)
    : { failure: result.parsed.constructorCallee };
}

export function flagOf(
  context: Context,
  bindings: CliBindings,
  expression: NodeRecord,
  key: string,
): FlagResult {
  const reader: Reader = { context, bindings };
  if (expression['type'] === 'Identifier') return declaredFlag(reader, expression, key);
  const result = readFlag(reader, expression);
  if (result.failure === undefined) return modelOf(result.parsed, key);
  const nested = expression['type'] === 'ObjectExpression';
  return { failure: nested ? enclosingMake(expression) : result.failure };
}

function enclosingMake(config: NodeRecord): NodeRecord {
  let current = parentOf(config);
  while (current !== undefined && current['type'] !== 'CallExpression') current = parentOf(current);
  return current === undefined ? config : calleeOf(current);
}
