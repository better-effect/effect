import type { ESTree, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nameOrValueOf, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

type Program = ESTree.Program;

/** One local name bound to an `effect` import. */
export interface EffectBinding {
  /** Local identifier in the file. */
  readonly local: string;
  /** Effect module (`Effect`, `Data`, ...), or `*` for the root namespace import. */
  readonly module: string;
  /** Import source, e.g. `effect` or `effect/Effect`. */
  readonly source: string;
  /** Import shape. */
  readonly shape: 'named' | 'namespace' | 'default';
}

/** A resolved `<module>.<member>` use. */
export interface EffectMember {
  readonly module: string;
  readonly member: string;
}

const ROOT_SOURCE = 'effect';
const SUBPATH_PREFIX = 'effect/';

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

function importBindings(statement: NodeRecord): readonly EffectBinding[] {
  const source = nameOrValueOf(statement['source']);
  if (source === undefined) return [];
  const subpath = source.startsWith(SUBPATH_PREFIX) ? source.slice(SUBPATH_PREFIX.length) : '';
  if (source !== ROOT_SOURCE && subpath === '') return [];
  const specifiers = Array.isArray(statement['specifiers'])
    ? (statement['specifiers'] as readonly NodeRecord[])
    : [];
  const found: EffectBinding[] = [];
  for (const specifier of specifiers) {
    const local = nameOrValueOf(specifier['local']);
    const binding = local === undefined ? undefined : bindingOf(specifier, local, source, subpath);
    if (binding !== undefined) found.push(binding);
  }
  return found;
}

/** Collects the local names bound to `effect` imports, keyed by local name. */
export function collectEffectBindings(program: Program): ReadonlyMap<string, EffectBinding> {
  const bindings = new Map<string, EffectBinding>();
  for (const statement of program.body as unknown as readonly NodeRecord[]) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    for (const binding of importBindings(statement)) bindings.set(binding.local, binding);
  }
  return bindings;
}

/** Field holding the single nested pattern of the wrapper pattern kinds. */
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
    for (const property of pattern['properties'] as readonly NodeRecord[]) {
      patternNames(property['type'] === 'Property' ? property['value'] : property, into);
    }
  } else if (type === 'ArrayPattern') {
    for (const element of pattern['elements'] as readonly unknown[]) patternNames(element, into);
  } else {
    const key = WRAPPED_PATTERN_KEY.get(type);
    if (key !== undefined) patternNames(pattern[key], into);
  }
}

function declarationNames(statement: NodeRecord, into: Set<string>): void {
  if (statement['type'] === 'VariableDeclaration') {
    for (const declarator of statement['declarations'] as readonly NodeRecord[]) {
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

const FUNCTION_SCOPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);
const BODY_SCOPES = new Set(['Program', 'BlockStatement', 'StaticBlock', 'TSModuleBlock']);

function declaredByFunction(scopeNode: NodeRecord, names: Set<string>): void {
  for (const param of scopeNode['params'] as readonly unknown[]) patternNames(param, names);
  if (scopeNode['type'] === 'FunctionExpression') patternNames(scopeNode['id'], names);
}

function declaredBySwitch(scopeNode: NodeRecord, names: Set<string>): void {
  for (const switchCase of scopeNode['cases'] as readonly NodeRecord[]) {
    for (const statement of switchCase['consequent'] as readonly NodeRecord[]) {
      declarationNames(statement, names);
    }
  }
}

/** Loop heads (`for (const a …)`) declare through the `init` or `left` field. */
function declaredByLoopHead(field: unknown, names: Set<string>): void {
  if (isRecord(field)) declarationNames(field, names);
}

/** Names declared directly by `scopeNode` (function parameters, block-level declarations, catch and loop bindings). */
export function declaredBy(scopeNode: NodeRecord): ReadonlySet<string> {
  const names = new Set<string>();
  const type = String(scopeNode['type']);
  if (FUNCTION_SCOPES.has(type)) declaredByFunction(scopeNode, names);
  else if (type === 'ClassExpression') patternNames(scopeNode['id'], names);
  else if (type === 'CatchClause') patternNames(scopeNode['param'], names);
  else if (type === 'ForStatement') declaredByLoopHead(scopeNode['init'], names);
  else if (type === 'ForInStatement' || type === 'ForOfStatement') {
    declaredByLoopHead(scopeNode['left'], names);
  } else if (BODY_SCOPES.has(type)) {
    for (const statement of scopeNode['body'] as readonly NodeRecord[]) {
      declarationNames(statement, names);
    }
  } else if (type === 'SwitchStatement') declaredBySwitch(scopeNode, names);
  return names;
}

/** True when `name` is redeclared by a scope between `from` and the program (imports do not count). */
function isShadowed(from: NodeRecord, name: string): boolean {
  let current = parentOf(from);
  while (current !== undefined) {
    if (declaredBy(current).has(name)) return true;
    current = parentOf(current);
  }
  return false;
}

function rootProgram(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

/** Imported member name behind a subpath named import (`import { gen as g } from 'effect/Effect'`). */
function importedName(identifier: NodeRecord, local: string): string {
  const program = rootProgram(identifier);
  if (program === undefined) return local;
  for (const statement of program['body'] as readonly NodeRecord[]) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    for (const specifier of statement['specifiers'] as readonly NodeRecord[]) {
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
  if (inner !== undefined && inner.module === '*') return { module: inner.member, member };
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

/**
 * Resolves `Effect.gen` (member expression), `Effect.Effect` (qualified name) and identifiers imported from
 * `effect/<Module>` to their module and member. Shadowed locals do not resolve.
 */
export function resolveEffectMember(
  node: Node,
  bindings: ReadonlyMap<string, EffectBinding>,
): EffectMember | undefined {
  const record = asRecord(node);
  if (record['type'] !== 'Identifier') return resolveQualified(record, bindings);
  const binding = resolveRoot(record, bindings);
  if (binding === undefined || binding.shape !== 'named' || binding.source === ROOT_SOURCE) {
    return undefined;
  }
  const parent = parentOf(record);
  if (
    parent !== undefined &&
    parent['type'] === 'MemberExpression' &&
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
  if (direct !== undefined && direct.module === 'Effect') {
    return direct.member === 'gen' || direct.member === 'fn';
  }
  if (callee['type'] === 'CallExpression' && isRecord(callee['callee'])) {
    const inner = resolveEffectMember(asNode(callee['callee']), bindings);
    return inner !== undefined && inner.module === 'Effect' && inner.member === 'fn';
  }
  return false;
}

/** True when `node` sits inside the generator function passed to `Effect.gen` or `Effect.fn`. */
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

/** The Effect bindings of the program node a visitor receives. */
export function effectBindingsOf(program: Node): ReadonlyMap<string, EffectBinding> {
  return collectEffectBindings(program as Program);
}
