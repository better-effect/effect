import type { Context, SourceCode } from '@oxlint/plugins';
import {
  asNode,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsInOrder } from '../../kit/ast.ts';
import { cliMemberOf } from './bindings.ts';
import type { CliBindings, CliMember } from './bindings.ts';

export interface FlagModel {
  readonly key: string;
  readonly name: string;
  readonly type: 'string' | 'boolean' | 'enum' | 'positional';
  readonly valueType: string;
  readonly options?: string;
  readonly defaultText?: string;
  readonly description?: string;
  readonly alias?: string;
  readonly declaration?: NodeRecord;
  readonly reference?: string;
}

export function variableDeclarationsOf(program: NodeRecord): Map<string, NodeRecord> {
  const found = new Map<string, NodeRecord>();
  for (const node of descendantsInOrder(program)) {
    if (node['type'] !== 'VariableDeclarator') continue;
    const name = identifierName(node['id']);
    if (name !== undefined) found.set(name, node);
  }
  return found;
}

interface ParsedFlag {
  readonly type: FlagModel['type'];
  readonly valueType: string;
  readonly options?: string;
  readonly name: string;
  readonly defaultText?: string;
  readonly description?: string;
  readonly alias?: string;
}

function textOf(sourceCode: SourceCode, node: NodeRecord): string {
  return sourceCode.getText(asNode(node));
}

function argsOf(call: NodeRecord): readonly NodeRecord[] {
  return nodesOf(call['arguments']);
}

function stringLiteral(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const value = node['value'];
  return typeof value === 'string' ? value : undefined;
}

function parseBase(
  context: Context,
  bindings: CliBindings,
  expression: NodeRecord,
): ParsedFlag | undefined {
  if (expression['type'] !== 'CallExpression' || !isRecord(expression['callee'])) return undefined;
  const member = cliMemberOf(context, bindings, expression['callee']);
  if (member === undefined || !isBaseModule(member)) return undefined;
  const [nameNode, valuesNode] = argsOf(expression);
  const name = stringLiteral(nameNode);
  if (name === undefined) return undefined;
  return parseBaseMember(context, member, name, valuesNode);
}

function isBaseModule(member: CliMember): boolean {
  return member.module === 'Flag' || member.module === 'Argument';
}

function parseBaseMember(
  context: Context,
  member: CliMember,
  name: string,
  valuesNode: NodeRecord | undefined,
): ParsedFlag | undefined {
  if (member.member === 'String') {
    return {
      type: member.module === 'Argument' ? 'positional' : 'string',
      valueType: 'string',
      name,
    };
  }
  if (member.module !== 'Flag') return undefined;
  if (member.member === 'Boolean') return { type: 'boolean', valueType: 'boolean', name };
  return literalFlag(context, member, name, valuesNode);
}

function literalFlag(
  context: Context,
  member: CliMember,
  name: string,
  valuesNode: NodeRecord | undefined,
): ParsedFlag | undefined {
  if (member.member !== 'Literals' || valuesNode?.['type'] !== 'ArrayExpression') return undefined;
  const values = nodesOf(valuesNode['elements']);
  if (values.length === 0 || values.some((value) => stringLiteral(value) === undefined))
    return undefined;
  return {
    type: 'enum',
    valueType: values.map((value) => textOf(context.sourceCode, value)).join(' | '),
    options: textOf(context.sourceCode, valuesNode),
    name,
  };
}

function wrapperMember(
  context: Context,
  bindings: CliBindings,
  call: NodeRecord,
): CliMember | undefined {
  if (call['type'] !== 'CallExpression' || !isRecord(call['callee'])) return undefined;
  return cliMemberOf(context, bindings, call['callee']);
}

function applyWrapper(
  context: Context,
  parsed: ParsedFlag,
  member: CliMember | undefined,
  value: NodeRecord | undefined,
): ParsedFlag | undefined {
  if (member === undefined || !isBaseModule(member) || value === undefined) return undefined;
  const literal = stringLiteral(value);
  if (member.member === 'withDescription' && literal !== undefined)
    return { ...parsed, description: literal };
  if (member.member === 'withAlias' && literal !== undefined && parsed.type !== 'positional') {
    return { ...parsed, alias: literal };
  }
  if (member.member === 'withDefault') {
    return { ...parsed, defaultText: textOf(context.sourceCode, value) };
  }
  return undefined;
}

function pipeWrapperCall(
  context: Context,
  bindings: CliBindings,
  expression: NodeRecord,
  depth: number,
): ParsedFlag | undefined {
  const callee = expression['callee'];
  if (!isRecord(callee) || !isRecord(callee['object'])) return undefined;
  let parsed = parseExpression(context, bindings, callee['object'], depth + 1);
  if (parsed === undefined) return undefined;
  for (const wrapper of argsOf(expression)) {
    const member = wrapperMember(context, bindings, wrapper);
    const value = argsOf(wrapper)[0];
    const next = applyWrapper(context, parsed, member, value);
    if (next === undefined) return undefined;
    parsed = next;
  }
  return parsed;
}

function directWrapperCall(
  context: Context,
  bindings: CliBindings,
  expression: NodeRecord,
  depth: number,
): ParsedFlag | undefined {
  const callee = expression['callee'];
  const member = isRecord(callee) ? cliMemberOf(context, bindings, callee) : undefined;
  const values = argsOf(expression);
  const first = values[0];
  const dataFirst =
    isRecord(first) && (first['type'] === 'CallExpression' || first['type'] === 'Identifier');
  if (!dataFirst || !isRecord(first)) return undefined;
  const parsed = parseExpression(context, bindings, first, depth + 1);
  return parsed === undefined ? undefined : applyWrapper(context, parsed, member, values[1]);
}

function wrapperCall(
  context: Context,
  bindings: CliBindings,
  expression: NodeRecord,
  depth: number,
): ParsedFlag | undefined {
  if (depth > 20 || expression['type'] !== 'CallExpression' || !isRecord(expression['callee']))
    return undefined;
  const callee = expression['callee'];
  if (callee['type'] === 'MemberExpression' && nameOrValueOf(callee['property']) === 'pipe') {
    return pipeWrapperCall(context, bindings, expression, depth);
  }
  return directWrapperCall(context, bindings, expression, depth);
}

function parseExpression(
  context: Context,
  bindings: CliBindings,
  expression: NodeRecord,
  depth = 0,
): ParsedFlag | undefined {
  if (depth > 20) return undefined;
  const base = parseBase(context, bindings, expression);
  if (base !== undefined) return base;
  return wrapperCall(context, bindings, expression, depth);
}

export function unsupportedFlagNode(
  context: Context,
  bindings: CliBindings,
  expression: NodeRecord,
  declarations: ReadonlyMap<string, NodeRecord>,
): NodeRecord | undefined {
  const init = initializerOf(expression, declarations) ?? expression;
  if (parseExpression(context, bindings, init) !== undefined) return undefined;
  return unsupportedBaseCallee(context, bindings, init);
}

function initializerOf(
  expression: NodeRecord,
  declarations: ReadonlyMap<string, NodeRecord>,
): NodeRecord | undefined {
  if (expression['type'] !== 'Identifier' || typeof expression['name'] !== 'string')
    return undefined;
  const declaration = declarations.get(expression['name']);
  return declaration !== undefined && isRecord(declaration['init'])
    ? declaration['init']
    : undefined;
}

function unsupportedBaseCallee(
  context: Context,
  bindings: CliBindings,
  init: NodeRecord,
): NodeRecord | undefined {
  if (init['type'] !== 'CallExpression' || !isRecord(init['callee'])) return undefined;
  const member = cliMemberOf(context, bindings, init['callee']);
  if (member?.module === 'Flag' || member?.module === 'Argument') return init['callee'];
  return undefined;
}

function propertyName(property: NodeRecord): string | undefined {
  if (property['type'] !== 'Property' || property['computed'] === true) return undefined;
  const key = property['key'];
  return identifierName(key) ?? stringLiteral(key);
}

export function flagOf(
  context: Context,
  bindings: CliBindings,
  expression: NodeRecord,
  key: string,
  lookup: ReadonlyMap<string, NodeRecord>,
): FlagModel | undefined {
  const resolved = resolveFlagExpression(expression, lookup);
  if (resolved === undefined) return undefined;
  const parsed = parseExpression(context, bindings, resolved.init);
  if (parsed === undefined) return undefined;
  return makeFlagModel(key, parsed, resolved.declaration, resolved.reference);
}

export function externalFlagReadFallback(
  context: Context,
  program: NodeRecord,
  bindings: CliBindings,
  declarations: ReadonlyMap<string, NodeRecord>,
  commandStatements: readonly NodeRecord[],
  commandFallback: NodeRecord | undefined,
): NodeRecord | undefined {
  for (const [name, declaration] of declarations) {
    const init = declaration['init'];
    if (!isRecord(init) || flagOf(context, bindings, init, name, declarations) === undefined)
      continue;
    if (!hasExternalRead(program, declaration, name, commandStatements)) continue;
    if (isRecord(init['callee'])) return init['callee'];
    return commandFallback ?? init;
  }
  return undefined;
}

export function hasExternalRead(
  program: NodeRecord,
  declaration: NodeRecord,
  name: string,
  commandStatements: readonly NodeRecord[],
): boolean {
  return descendantsInOrder(program).some(
    (node) =>
      node['type'] === 'Identifier' &&
      identifierName(node) === name &&
      node !== declaration['id'] &&
      !isTypeParameterName(node) &&
      !commandStatements.some((statement) => {
        const [start, end] = rangeOf(node);
        const [statementStart, statementEnd] = rangeOf(statement);
        return statementStart <= start && end <= statementEnd;
      }),
  );
}

export function isTypeParameterName(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return (
    isRecord(parent) &&
    [
      'TSFunctionType',
      'TSCallSignatureDeclaration',
      'TSConstructSignatureDeclaration',
      'TSMethodSignature',
    ].includes(String(parent['type'])) &&
    nodesOf(parent['params']).includes(node)
  );
}

interface ResolvedFlagExpression {
  readonly init: NodeRecord;
  readonly declaration?: NodeRecord;
  readonly reference?: string;
}

function resolveFlagExpression(
  expression: NodeRecord,
  lookup: ReadonlyMap<string, NodeRecord>,
): ResolvedFlagExpression | undefined {
  if (expression['type'] !== 'Identifier' || typeof expression['name'] !== 'string') {
    return { init: expression };
  }
  const declarator = lookup.get(expression['name']);
  if (declarator === undefined || !isRecord(declarator['init'])) return undefined;
  return { init: declarator['init'], declaration: declarator, reference: expression['name'] };
}

function makeFlagModel(
  key: string,
  parsed: ParsedFlag,
  declaration: NodeRecord | undefined,
  reference: string | undefined,
): FlagModel {
  return {
    key,
    name: parsed.name,
    type: parsed.type,
    valueType: parsed.valueType,
    ...(parsed.options === undefined ? {} : { options: parsed.options }),
    ...(parsed.defaultText === undefined ? {} : { defaultText: parsed.defaultText }),
    ...(parsed.description === undefined ? {} : { description: parsed.description }),
    ...(parsed.alias === undefined ? {} : { alias: parsed.alias }),
    ...(declaration === undefined ? {} : { declaration }),
    ...(reference === undefined ? {} : { reference }),
  };
}

export function configProperties(config: NodeRecord): readonly NodeRecord[] | undefined {
  if (config['type'] !== 'ObjectExpression') return undefined;
  const properties = nodesOf(config['properties']);
  return properties.every(
    (property) =>
      property['type'] === 'Property' && property['kind'] !== 'get' && property['kind'] !== 'set',
  )
    ? properties
    : undefined;
}

export function configKey(property: NodeRecord): string | undefined {
  return propertyName(property);
}

export function flagArgsText(flags: readonly FlagModel[]): string {
  return flags
    .map((flag) => {
      const key = /^[A-Za-z_$][\w$]*$/.test(flag.name) ? flag.name : `'${flag.name}'`;
      const fields = [`type: '${flag.type}'`];
      if (flag.options !== undefined) fields.push(`options: ${flag.options}`);
      if (flag.defaultText !== undefined) fields.push(`default: ${flag.defaultText}`);
      else if (flag.type === 'boolean') fields.push('default: false');
      else fields.push('required: true');
      if (flag.description !== undefined) fields.push(`description: '${flag.description}'`);
      if (flag.alias !== undefined) fields.push(`alias: '${flag.alias}'`);
      return `${key}: { ${fields.join(', ')} }`;
    })
    .join(', ');
}

export function handlerParameterType(flags: readonly FlagModel[]): string {
  return `{ ${flags.map((flag) => `readonly ${flag.key}: ${flag.valueType}`).join('; ')} }`;
}

export function handlerArgs(flags: readonly FlagModel[]): string {
  return `{ ${flags
    .map((flag) => {
      const access = /^[A-Za-z_$][\w$]*$/.test(flag.name)
        ? `args.${flag.name}`
        : `args['${flag.name.replaceAll("'", "\\'")}']`;
      return `${flag.key}: ${access}`;
    })
    .join(', ')} }`;
}
