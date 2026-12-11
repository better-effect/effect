import { descendantNodes, identifierName, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { listOf } from '../../kit/node-guards.ts';

const STRING_RESULT_METHODS: ReadonlySet<string> = new Set([
  'charAt',
  'slice',
  'substring',
  'toLowerCase',
  'toUpperCase',
  'trim',
  'trimEnd',
  'trimStart',
]);
const SAFE_STRING_METHODS: ReadonlySet<string> = new Set([
  ...STRING_RESULT_METHODS,
  'charCodeAt',
  'endsWith',
  'includes',
  'indexOf',
  'lastIndexOf',
  'startsWith',
]);
const ANY_VALUE_UNARY: ReadonlySet<string> = new Set(['!', 'typeof', 'void']);
const PRIMITIVE_UNARY: ReadonlySet<string> = new Set(['-', '+']);
const ANY_VALUE_BINARY: ReadonlySet<string> = new Set(['===', '!==']);
const PRIMITIVE_BINARY: ReadonlySet<string> = new Set([
  '<',
  '<=',
  '>',
  '>=',
  '==',
  '!=',
  '+',
  '-',
  '*',
  '/',
  '%',
]);

type ParameterKind = 'string' | 'primitive' | 'untyped';

const KEYWORD_KINDS: ReadonlyMap<string, ParameterKind> = new Map([
  ['TSStringKeyword', 'string'],
  ['TSNumberKeyword', 'primitive'],
  ['TSBooleanKeyword', 'primitive'],
]);

type Binding = 'pending' | 'ready' | 'caught';

type Names = ReadonlyMap<string, Binding>;

interface Check {
  readonly parameter: string | undefined;
  readonly kind: ParameterKind;
}

interface Site extends Check {
  readonly names: Names;
}

function recordsIn(value: unknown): readonly NodeRecord[] {
  return Array.isArray(value) ? listOf(value).filter(isRecord) : [];
}

function declare(names: Names, declared: readonly string[], binding: Binding): Names {
  const next = new Map(names);
  for (const name of declared) {
    if (next.get(name) !== 'caught') next.set(name, binding);
  }
  return next;
}

function declaredNames(statement: NodeRecord): readonly string[] {
  if (statement['type'] !== 'VariableDeclaration') return [];
  return recordsIn(statement['declarations']).flatMap(
    (declarator) => identifierName(declarator['id']) ?? [],
  );
}

function isParameter(node: unknown, site: Site): boolean {
  const name = identifierName(node);
  return name !== undefined && name === site.parameter && !site.names.has(name);
}

function isReadable(node: NodeRecord, site: Site): boolean {
  return site.names.get(String(node['name'])) === 'ready' || isParameter(node, site);
}

function isPlainLiteral(node: unknown): node is NodeRecord {
  if (!isRecord(node) || node['type'] !== 'Literal') return false;
  if (node['regex'] != null || node['bigint'] != null) return false;
  const value = node['value'];
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}

function isTextOrNumber(node: unknown): boolean {
  return isPlainLiteral(node) && ['string', 'number'].includes(typeof node['value']);
}

function methodOf(call: NodeRecord): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return undefined;
  return callee['computed'] === true ? undefined : identifierName(callee['property']);
}

function isStringReceiver(node: unknown, site: Site): boolean {
  if (isParameter(node, site)) return true;
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  return STRING_RESULT_METHODS.has(methodOf(node) ?? '') && isSafeStringCall(node, site);
}

function isSafeStringCall(call: NodeRecord, site: Site): boolean {
  const callee = call['callee'];
  if (site.kind !== 'string' || !isRecord(callee)) return false;
  return (
    SAFE_STRING_METHODS.has(methodOf(call) ?? '') &&
    isStringReceiver(callee['object'], site) &&
    recordsIn(call['arguments']).every(isTextOrNumber)
  );
}

function isParameterRead(member: NodeRecord, site: Site): boolean {
  if (site.kind === 'untyped' || !isParameter(member['object'], site)) return false;
  const property = member['property'];
  return member['computed'] === true
    ? isPlainLiteral(property)
    : identifierName(property) !== undefined;
}

function allows(
  operator: unknown,
  always: ReadonlySet<string>,
  whenPrimitive: ReadonlySet<string>,
  site: Site,
): boolean {
  const name = String(operator);
  return always.has(name) || (site.kind !== 'untyped' && whenPrimitive.has(name));
}

function operandsOf(node: NodeRecord, site: Site): readonly unknown[] | undefined {
  switch (node['type']) {
    case 'ChainExpression':
      return [node['expression']];
    case 'UnaryExpression':
      return allows(node['operator'], ANY_VALUE_UNARY, PRIMITIVE_UNARY, site)
        ? [node['argument']]
        : undefined;
    case 'BinaryExpression':
      return allows(node['operator'], ANY_VALUE_BINARY, PRIMITIVE_BINARY, site)
        ? [node['left'], node['right']]
        : undefined;
    case 'LogicalExpression':
      return [node['left'], node['right']];
    case 'ConditionalExpression':
      return [node['test'], node['consequent'], node['alternate']];
    case 'TemplateLiteral':
      return site.kind === 'untyped' ? undefined : recordsIn(node['expressions']);
    default:
      return undefined;
  }
}

function isPureExpression(node: unknown, site: Site): boolean {
  if (!isRecord(node)) return false;
  switch (node['type']) {
    case 'Literal':
      return isPlainLiteral(node);
    case 'Identifier':
      return isReadable(node, site);
    case 'MemberExpression':
      return isParameterRead(node, site);
    case 'CallExpression':
      return isSafeStringCall(node, site);
    default:
      return operandsOf(node, site)?.every((operand) => isPureExpression(operand, site)) === true;
  }
}

function isAbsentOrPure(node: unknown, site: Site): boolean {
  return node == null || isPureExpression(node, site);
}

function isPureList(statements: unknown, site: Site): boolean {
  const list = recordsIn(statements);
  let names = declare(site.names, list.flatMap(declaredNames), 'pending');
  for (const statement of list) {
    if (!isPureStatement(statement, { ...site, names })) return false;
    names = declare(names, declaredNames(statement), 'ready');
  }
  return true;
}

function isPureDeclaration(node: NodeRecord, site: Site): boolean {
  if (!['const', 'let'].includes(String(node['kind'])) || node['declare'] === true) return false;
  return recordsIn(node['declarations']).every(
    (declarator) =>
      identifierName(declarator['id']) !== undefined && isAbsentOrPure(declarator['init'], site),
  );
}

function canEscapeGuard(node: NodeRecord): boolean {
  if (isFunctionNode(node) || identifierName(node) === 'eval') return true;
  const left = node['left'];
  switch (node['type']) {
    case 'AssignmentExpression':
    case 'UpdateExpression':
      return true;
    case 'ForInStatement':
    case 'ForOfStatement':
      return !isRecord(left) || left['type'] !== 'VariableDeclaration';
    case 'VariableDeclaration':
      return node['kind'] === 'var';
    default:
      return false;
  }
}

function isPureHandler(handler: unknown, site: Site): boolean {
  if (!isRecord(handler)) return false;
  const param = handler['param'];
  const caught = identifierName(param);
  if (param != null && caught === undefined) return false;
  const names = declare(site.names, caught === undefined ? [] : [caught], 'caught');
  return isPureStatement(handler['body'], { ...site, names });
}

function isPureTry(node: NodeRecord, site: Site): boolean {
  const block = node['block'];
  const finalizer = node['finalizer'];
  return (
    isRecord(block) &&
    !descendantNodes(block).some(canEscapeGuard) &&
    isPureHandler(node['handler'], site) &&
    (finalizer == null || isPureStatement(finalizer, site))
  );
}

function isPureBranching(node: NodeRecord, site: Site): boolean {
  const alternate = node['alternate'];
  return (
    isPureExpression(node['test'], site) &&
    isPureStatement(node['consequent'], site) &&
    (alternate == null || isPureStatement(alternate, site))
  );
}

function isPureStatement(node: unknown, site: Site): boolean {
  if (!isRecord(node)) return false;
  switch (node['type']) {
    case 'EmptyStatement':
      return true;
    case 'BlockStatement':
      return isPureList(node['body'], site);
    case 'ReturnStatement':
      return isAbsentOrPure(node['argument'], site);
    case 'IfStatement':
      return isPureBranching(node, site);
    case 'VariableDeclaration':
      return isPureDeclaration(node, site);
    case 'TryStatement':
      return isPureTry(node, site);
    default:
      return false;
  }
}

function keywordOf(call: NodeRecord, parameter: unknown): unknown {
  const holder = call['typeArguments'] ?? call['typeParameters'];
  const [argument] = isRecord(holder) ? recordsIn(holder['params']) : [];
  if (argument !== undefined) return argument['type'];
  const annotation = isRecord(parameter) ? parameter['typeAnnotation'] : undefined;
  const annotated = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  return isRecord(annotated) ? annotated['type'] : undefined;
}

function isInlineCheck(node: unknown): node is NodeRecord {
  if (!isRecord(node) || node['async'] === true || node['generator'] === true) return false;
  return ['ArrowFunctionExpression', 'FunctionExpression'].includes(String(node['type']));
}

function isPureCheck(call: NodeRecord): boolean {
  const args = recordsIn(call['arguments']);
  const [check] = args;
  if (args.length !== 1 || !isInlineCheck(check)) return false;
  const params = recordsIn(check['params']);
  const [first] = params;
  const parameter = identifierName(first);
  if (params.length > 1 || (first !== undefined && parameter === undefined)) return false;
  const kind = KEYWORD_KINDS.get(String(keywordOf(call, first))) ?? 'untyped';
  const site: Site = { parameter, kind, names: new Map() };
  const body = check['body'];
  return isRecord(body) && body['type'] === 'BlockStatement'
    ? isPureStatement(body, site)
    : isPureExpression(body, site);
}

export function canThrow(call: NodeRecord): boolean {
  return !isPureCheck(call);
}
