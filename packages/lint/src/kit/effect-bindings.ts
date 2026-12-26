import type { ESTree, Node } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  childNodes,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
} from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isTypeOnlyNamespace } from './namespace-visibility.ts';

type Program = ESTree.Program;

export interface EffectBinding {
  readonly local: string;
  readonly module: string;
  readonly source: string;
  readonly shape: 'named' | 'namespace' | 'default';
}

export interface EffectMember {
  readonly module: string;
  readonly member: string;
}

const ROOT_SOURCE = 'effect';
const SUBPATH_PREFIX = 'effect/';
const TELEMETRY_ROOT = '@effect/opentelemetry';
const TELEMETRY_MODULE = 'opentelemetry';

function bindingOf(
  specifier: NodeRecord,
  local: string,
  source: string,
  subpath: string,
): EffectBinding | undefined {
  const type = specifier['type'];
  if (type === 'ImportSpecifier') {
    const imported = nameOrValueOf(specifier['imported']) ?? local;
    return { local, module: subpath === '' ? imported : subpath, source, shape: 'named' };
  }
  const shape = type === 'ImportNamespaceSpecifier' ? 'namespace' : 'default';
  if (type !== 'ImportNamespaceSpecifier' && type !== 'ImportDefaultSpecifier') return undefined;
  return { local, module: subpath === '' ? '*' : subpath, source, shape };
}

function subpathOf(source: string): string | undefined {
  if (source === ROOT_SOURCE) return '';
  if (source.startsWith(SUBPATH_PREFIX)) return source.slice(SUBPATH_PREFIX.length);
  if (source === TELEMETRY_ROOT) return TELEMETRY_MODULE;
  if (source.startsWith(`${TELEMETRY_ROOT}/`)) {
    return `${TELEMETRY_MODULE}/${source.slice(TELEMETRY_ROOT.length + 1)}`;
  }
  return undefined;
}

function importBindings(statement: NodeRecord): readonly EffectBinding[] {
  const source = nameOrValueOf(statement['source']);
  if (source === undefined) return [];
  const subpath = subpathOf(source);
  if (subpath === undefined || (source !== ROOT_SOURCE && subpath === '')) return [];
  const found: EffectBinding[] = [];
  for (const specifier of nodesOf(statement['specifiers'])) {
    const local = nameOrValueOf(specifier['local']);
    const binding = local === undefined ? undefined : bindingOf(specifier, local, source, subpath);
    if (binding !== undefined) found.push(binding);
  }
  return found;
}

export function collectEffectBindings(program: Program): ReadonlyMap<string, EffectBinding> {
  const bindings = new Map<string, EffectBinding>();
  for (const statement of nodesOf(asRecord(program)['body'])) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    for (const binding of importBindings(statement)) bindings.set(binding.local, binding);
  }
  return bindings;
}

const WRAPPED_PATTERN_KEY: ReadonlyMap<string, string> = new Map([
  ['AssignmentPattern', 'left'],
  ['RestElement', 'argument'],
  ['TSParameterProperty', 'parameter'],
]);

function patternNames(pattern: unknown, into: Set<string>): void {
  if (!isRecord(pattern)) return;
  const type = String(pattern['type']);
  if (type === 'Identifier') {
    if (typeof pattern['name'] === 'string') into.add(pattern['name']);
  } else if (type === 'ObjectPattern') {
    for (const property of nodesOf(pattern['properties'])) {
      patternNames(property['type'] === 'Property' ? property['value'] : property, into);
    }
  } else if (type === 'ArrayPattern') {
    for (const element of nodesOf(pattern['elements'])) patternNames(element, into);
  } else {
    const key = WRAPPED_PATTERN_KEY.get(type);
    if (key !== undefined) patternNames(pattern[key], into);
  }
}

function declarationNames(statement: NodeRecord, into: Set<string>): void {
  if (statement['type'] === 'VariableDeclaration') {
    for (const declarator of nodesOf(statement['declarations'])) {
      patternNames(declarator['id'], into);
    }
  } else if (
    statement['type'] === 'FunctionDeclaration' ||
    statement['type'] === 'ClassDeclaration'
  ) {
    patternNames(statement['id'], into);
  } else if (
    statement['type'] === 'ExportNamedDeclaration' ||
    statement['type'] === 'ExportDefaultDeclaration'
  ) {
    if (isRecord(statement['declaration'])) declarationNames(statement['declaration'], into);
  }
}

function isFunctionScope(type: string): boolean {
  return (
    type === 'FunctionDeclaration' ||
    type === 'FunctionExpression' ||
    type === 'ArrowFunctionExpression'
  );
}

function isBodyScope(type: string): boolean {
  return (
    type === 'Program' ||
    type === 'BlockStatement' ||
    type === 'StaticBlock' ||
    type === 'TSModuleBlock'
  );
}

function declaredByFunction(scopeNode: NodeRecord, names: Set<string>): void {
  for (const param of nodesOf(scopeNode['params'])) patternNames(param, names);
  if (scopeNode['type'] === 'FunctionExpression') patternNames(scopeNode['id'], names);
}

function declaredBySwitch(scopeNode: NodeRecord, names: Set<string>): void {
  for (const switchCase of nodesOf(scopeNode['cases'])) {
    for (const statement of nodesOf(switchCase['consequent'])) {
      declarationNames(statement, names);
    }
  }
}

function declaredByLoopHead(field: unknown, names: Set<string>): void {
  if (isRecord(field)) declarationNames(field, names);
}

export function declaredBy(scopeNode: NodeRecord): ReadonlySet<string> {
  const names = new Set<string>();
  const type = String(scopeNode['type']);
  if (isFunctionScope(type)) declaredByFunction(scopeNode, names);
  else if (type === 'ClassExpression') patternNames(scopeNode['id'], names);
  else if (type === 'CatchClause') patternNames(scopeNode['param'], names);
  else if (type === 'ForStatement') declaredByLoopHead(scopeNode['init'], names);
  else if (type === 'ForInStatement' || type === 'ForOfStatement') {
    declaredByLoopHead(scopeNode['left'], names);
  } else if (isBodyScope(type)) {
    for (const statement of nodesOf(scopeNode['body'])) {
      declarationNames(statement, names);
    }
  } else if (type === 'SwitchStatement') declaredBySwitch(scopeNode, names);
  return names;
}

function isVarBoundary(node: NodeRecord): boolean {
  const type = String(node['type']);
  return isFunctionScope(type) || type === 'StaticBlock' || type === 'TSModuleBlock';
}

function hoistsVar(node: NodeRecord, name: string): boolean {
  if (node['type'] === 'VariableDeclaration' && node['kind'] === 'var') {
    const names = new Set<string>();
    declarationNames(node, names);
    if (names.has(name)) return true;
  }
  return childNodes(node).some((child) => !isVarBoundary(child) && hoistsVar(child, name));
}

const TS_VALUE_DECLARATIONS: ReadonlySet<string> = new Set([
  'TSDeclareFunction',
  'TSEnumDeclaration',
  'TSImportEqualsDeclaration',
  'TSModuleDeclaration',
]);

function rootNameOf(id: unknown): string | undefined {
  return isRecord(id) && id['type'] === 'TSQualifiedName'
    ? rootNameOf(id['left'])
    : identifierName(id);
}

const TS_NAMESPACE_DECLARATIONS: ReadonlySet<string> = new Set([
  'TSEnumDeclaration',
  'TSImportEqualsDeclaration',
  'TSModuleDeclaration',
]);

function declaresTsNamespace(statement: NodeRecord, name: string): boolean {
  const { declaration } = statement;
  if (isRecord(declaration)) return declaresTsNamespace(declaration, name);
  return (
    TS_NAMESPACE_DECLARATIONS.has(String(statement['type'])) && rootNameOf(statement['id']) === name
  );
}

function declaresTsValue(statement: NodeRecord, name: string): boolean {
  const { declaration } = statement;
  if (isRecord(declaration)) return declaresTsValue(declaration, name);
  if (!TS_VALUE_DECLARATIONS.has(String(statement['type']))) return false;
  const isErased = statement['type'] === 'TSModuleDeclaration' && isTypeOnlyNamespace(statement);
  return !isErased && rootNameOf(statement['id']) === name;
}

function statementsOf(scopeNode: NodeRecord): readonly NodeRecord[] {
  const inCases = nodesOf(scopeNode['cases']).flatMap((item) => nodesOf(item['consequent']));
  return [...nodesOf(scopeNode['body']), ...inCases];
}

function bindsFor(scopeNode: NodeRecord, child: NodeRecord, name: string): boolean {
  if (scopeNode['discriminant'] === child) return false;
  if (declaredBy(scopeNode).has(name)) return true;
  if (statementsOf(scopeNode).some((item) => declaresTsValue(item, name))) return true;
  const isOutsideBody = isFunctionScope(String(scopeNode['type'])) && scopeNode['body'] !== child;
  return isVarBoundary(scopeNode) && !isOutsideBody && hoistsVar(scopeNode, name);
}

function bindsNamespaceFor(scopeNode: NodeRecord, name: string): boolean {
  return statementsOf(scopeNode).some((item) => declaresTsNamespace(item, name));
}

function isTypeQualifier(identifier: NodeRecord): boolean {
  let child = identifier;
  let current = parentOf(identifier);
  while (current?.['type'] === 'TSQualifiedName') {
    child = current;
    current = parentOf(current);
  }
  return child !== identifier && current?.['type'] !== 'TSTypeQuery';
}

function hiddenUpTo(from: NodeRecord, name: string, end: NodeRecord | undefined): boolean {
  const isQualifier = isTypeQualifier(from);
  let child = from;
  let current = parentOf(from);
  while (current !== undefined && current !== end) {
    const binds = isQualifier ? bindsNamespaceFor(current, name) : bindsFor(current, child, name);
    if (binds) return true;
    child = current;
    current = parentOf(current);
  }
  return false;
}

function isShadowed(from: NodeRecord, name: string): boolean {
  return hiddenUpTo(from, name, undefined);
}

export function isHiddenInModule(from: NodeRecord, name: string): boolean {
  return hiddenUpTo(from, name, rootProgram(from));
}

function rootProgram(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

function importedName(identifier: NodeRecord, local: string): string {
  const program = rootProgram(identifier);
  if (program === undefined) return local;
  for (const statement of nodesOf(program['body'])) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    for (const specifier of nodesOf(statement['specifiers'])) {
      if (specifier['type'] === 'ImportSpecifier' && nameOrValueOf(specifier['local']) === local) {
        return nameOrValueOf(specifier['imported']) ?? local;
      }
    }
  }
  return local;
}

function isModuleBinding(binding: EffectBinding): boolean {
  return binding.shape !== 'named' || binding.source === ROOT_SOURCE;
}

function resolveRoot(
  identifier: NodeRecord,
  bindings: ReadonlyMap<string, EffectBinding>,
): EffectBinding | undefined {
  const name = nameOrValueOf(identifier);
  if (name === undefined) return undefined;
  const binding = bindings.get(name);
  if (binding === undefined || isShadowed(identifier, name)) return undefined;
  return binding;
}

function resolvePair(
  object: NodeRecord,
  member: string,
  bindings: ReadonlyMap<string, EffectBinding>,
): EffectMember | undefined {
  if (object['type'] === 'Identifier') {
    const binding = resolveRoot(object, bindings);
    if (binding === undefined || !isModuleBinding(binding)) return undefined;
    return { module: binding.module, member };
  }
  const inner = resolveQualified(object, bindings);
  if (inner?.module === '*') return { module: inner.member, member };
  return undefined;
}

function resolveQualified(
  node: NodeRecord,
  bindings: ReadonlyMap<string, EffectBinding>,
): EffectMember | undefined {
  if (node['type'] === 'MemberExpression' && node['computed'] !== true) {
    const member = nameOrValueOf(node['property']);
    if (member === undefined || !isRecord(node['object'])) return undefined;
    return resolvePair(node['object'], member, bindings);
  }
  if (node['type'] === 'TSQualifiedName') {
    const member = nameOrValueOf(node['right']);
    if (member === undefined || !isRecord(node['left'])) return undefined;
    return resolvePair(node['left'], member, bindings);
  }
  return undefined;
}

export function resolveEffectMember(
  node: Node,
  bindings: ReadonlyMap<string, EffectBinding>,
): EffectMember | undefined {
  const record = asRecord(node);
  if (record['type'] !== 'Identifier') return resolveQualified(record, bindings);
  const binding = resolveRoot(record, bindings);
  if (binding?.shape !== 'named' || binding.source === ROOT_SOURCE) {
    return undefined;
  }
  const parent = parentOf(record);
  if (
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === record &&
    parent['computed'] !== true
  ) {
    return undefined;
  }
  return { module: binding.module, member: importedName(record, binding.local) };
}

function isGeneratorFunction(node: NodeRecord): boolean {
  return node['type'] === 'FunctionExpression' && node['generator'] === true;
}

function isGeneratorOwner(call: NodeRecord, bindings: ReadonlyMap<string, EffectBinding>): boolean {
  if (call['type'] !== 'CallExpression' || !isRecord(call['callee'])) return false;
  const callee = call['callee'];
  const direct = resolveEffectMember(asNode(callee), bindings);
  if (direct?.module === 'Effect') {
    return direct.member === 'gen' || direct.member === 'fn';
  }
  if (callee['type'] === 'CallExpression' && isRecord(callee['callee'])) {
    const inner = resolveEffectMember(asNode(callee['callee']), bindings);
    return inner?.module === 'Effect' && inner.member === 'fn';
  }
  return false;
}

export function isInsideEffectGenerator(
  node: Node,
  bindings: ReadonlyMap<string, EffectBinding>,
): boolean {
  let current = parentOf(asRecord(node));
  while (current !== undefined) {
    if (isGeneratorFunction(current)) {
      const parent = parentOf(current);
      if (parent !== undefined && isGeneratorOwner(parent, bindings)) return true;
    }
    current = parentOf(current);
  }
  return false;
}

const isProgram = (node: Node): node is Node & Program => asRecord(node)['type'] === 'Program';

export function effectBindingsOf(program: Node): ReadonlyMap<string, EffectBinding> {
  return isProgram(program) ? collectEffectBindings(program) : new Map();
}
