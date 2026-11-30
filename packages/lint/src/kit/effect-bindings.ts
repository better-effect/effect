import type { ESTree, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf } from './ast.ts';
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

function nameOf(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value['name'] === 'string') return value['name'];
  return typeof value['value'] === 'string' ? value['value'] : undefined;
}

/** Collects the local names bound to `effect` imports, keyed by local name. */
export function collectEffectBindings(program: Program): ReadonlyMap<string, EffectBinding> {
  const bindings = new Map<string, EffectBinding>();
  for (const statement of program.body as unknown as readonly NodeRecord[]) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    const source = nameOf(statement['source']);
    if (source === undefined) continue;
    const subpath = source.startsWith(SUBPATH_PREFIX) ? source.slice(SUBPATH_PREFIX.length) : '';
    if (source !== ROOT_SOURCE && subpath === '') continue;
    const specifiers = Array.isArray(statement['specifiers'])
      ? (statement['specifiers'] as readonly NodeRecord[])
      : [];
    for (const specifier of specifiers) {
      const local = nameOf(specifier['local']);
      if (local === undefined) continue;
      if (specifier['type'] === 'ImportSpecifier') {
        const imported = nameOf(specifier['imported']) ?? local;
        const module = subpath === '' ? imported : subpath;
        bindings.set(local, { local, module, source, shape: 'named' });
      } else if (specifier['type'] === 'ImportNamespaceSpecifier') {
        bindings.set(local, {
          local,
          module: subpath === '' ? '*' : subpath,
          source,
          shape: 'namespace',
        });
      } else if (specifier['type'] === 'ImportDefaultSpecifier') {
        bindings.set(local, {
          local,
          module: subpath === '' ? '*' : subpath,
          source,
          shape: 'default',
        });
      }
    }
  }
  return bindings;
}

function patternNames(pattern: unknown, into: Set<string>): void {
  if (!isRecord(pattern)) return;
  switch (pattern['type']) {
    case 'Identifier':
      if (typeof pattern['name'] === 'string') into.add(pattern['name']);
      return;
    case 'ObjectPattern':
      for (const property of pattern['properties'] as readonly NodeRecord[]) {
        patternNames(property['type'] === 'Property' ? property['value'] : property, into);
      }
      return;
    case 'ArrayPattern':
      for (const element of pattern['elements'] as readonly unknown[]) patternNames(element, into);
      return;
    case 'AssignmentPattern':
      patternNames(pattern['left'], into);
      return;
    case 'RestElement':
      patternNames(pattern['argument'], into);
      return;
    case 'TSParameterProperty':
      patternNames(pattern['parameter'], into);
      return;
    default:
      return;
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

/** Names declared directly by `scopeNode` (function parameters, block-level declarations, catch and loop bindings). */
function declaredBy(scopeNode: NodeRecord): ReadonlySet<string> {
  const names = new Set<string>();
  switch (scopeNode['type']) {
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
      for (const param of scopeNode['params'] as readonly unknown[]) patternNames(param, names);
      if (scopeNode['type'] === 'FunctionExpression') patternNames(scopeNode['id'], names);
      break;
    case 'ClassExpression':
      patternNames(scopeNode['id'], names);
      break;
    case 'CatchClause':
      patternNames(scopeNode['param'], names);
      break;
    case 'ForStatement':
      if (isRecord(scopeNode['init'])) declarationNames(scopeNode['init'], names);
      break;
    case 'ForInStatement':
    case 'ForOfStatement':
      if (isRecord(scopeNode['left'])) declarationNames(scopeNode['left'], names);
      break;
    case 'Program':
    case 'BlockStatement':
    case 'StaticBlock':
    case 'TSModuleBlock':
      for (const statement of scopeNode['body'] as readonly NodeRecord[]) {
        declarationNames(statement, names);
      }
      break;
    case 'SwitchStatement':
      for (const switchCase of scopeNode['cases'] as readonly NodeRecord[]) {
        for (const statement of switchCase['consequent'] as readonly NodeRecord[]) {
          declarationNames(statement, names);
        }
      }
      break;
    default:
      break;
  }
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
      if (specifier['type'] === 'ImportSpecifier' && nameOf(specifier['local']) === local) {
        return nameOf(specifier['imported']) ?? local;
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
  const name = nameOf(identifier);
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
    const member = nameOf(node['property']);
    if (member === undefined || !isRecord(node['object'])) return undefined;
    return resolvePair(node['object'], member, bindings);
  }
  if (node['type'] === 'TSQualifiedName') {
    const member = nameOf(node['right']);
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
