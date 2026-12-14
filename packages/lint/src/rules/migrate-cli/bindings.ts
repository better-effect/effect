import {
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

export type CliModule = 'Command' | 'Flag' | 'Argument';
export type CliBindings = ReadonlyMap<string, CliModule | 'root'>;

export interface CliMember {
  readonly module: CliModule;
  readonly member: string;
}

export interface TreeScope {
  readonly text: string;
  readonly program: NodeRecord;
  readonly bindings: CliBindings;
  readonly effect: ReadonlyMap<string, EffectBinding>;
  readonly platform: ReadonlyMap<string, string>;
  readonly bad: NodeRecord[];
  readonly consumed: Set<NodeRecord>;
}

const ROOT_SOURCES: ReadonlySet<string> = new Set(['effect/cli', 'effect/unstable/cli']);
const CLI_MODULES: ReadonlySet<string> = new Set(['Command', 'Flag', 'Argument']);

export function isCliModule(name: string | undefined): name is CliModule {
  return name !== undefined && CLI_MODULES.has(name);
}

function subpathModule(source: string): CliModule | undefined {
  const match = /^effect\/(?:unstable\/)?cli\/(Command|Flag|Argument)$/.exec(source);
  return isCliModule(match?.[1]) ? match[1] : undefined;
}

function rootSpecifier(specifier: NodeRecord): CliModule | 'root' | undefined {
  if (specifier['type'] === 'ImportNamespaceSpecifier') return 'root';
  if (specifier['type'] !== 'ImportSpecifier') return undefined;
  const imported = nameOrValueOf(specifier['imported']);
  return isCliModule(imported) ? imported : undefined;
}

function subpathSpecifier(specifier: NodeRecord, module: CliModule): CliModule | undefined {
  if (specifier['type'] !== 'ImportSpecifier') return module;
  return nameOrValueOf(specifier['imported']) === module ? module : undefined;
}

function specifierBinding(source: string, specifier: NodeRecord): CliModule | 'root' | undefined {
  if (ROOT_SOURCES.has(source)) return rootSpecifier(specifier);
  const module = subpathModule(source);
  return module === undefined ? undefined : subpathSpecifier(specifier, module);
}

export function cliBindingsOf(program: NodeRecord): CliBindings {
  const bindings = new Map<string, CliModule | 'root'>();
  for (const statement of nodesOf(program['body'])) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    const source = nameOrValueOf(statement['source']);
    if (source === undefined) continue;
    for (const specifier of nodesOf(statement['specifiers'])) {
      const local = nameOrValueOf(specifier['local']);
      const binding = specifierBinding(source, specifier);
      if (local !== undefined && binding !== undefined) bindings.set(local, binding);
    }
  }
  return bindings;
}

export function platformBindingsOf(program: NodeRecord): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const statement of nodesOf(program['body'])) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    if (nameOrValueOf(statement['source']) !== '@effect/platform-node') continue;
    for (const specifier of nodesOf(statement['specifiers'])) {
      const local = nameOrValueOf(specifier['local']);
      const imported = nameOrValueOf(specifier['imported']);
      if (
        specifier['type'] === 'ImportSpecifier' &&
        local !== undefined &&
        imported !== undefined
      ) {
        found.set(local, imported);
      }
    }
  }
  return found;
}

function moduleOfObject(object: unknown, bindings: CliBindings): CliModule | undefined {
  const name = identifierName(object);
  const bound = name === undefined ? undefined : bindings.get(name);
  return isCliModule(bound) ? bound : undefined;
}

function qualifiedModule(object: unknown, bindings: CliBindings): CliModule | undefined {
  if (!isRecord(object) || object['type'] !== 'MemberExpression') return undefined;
  if (object['computed'] === true || identifierName(object['object']) === undefined) {
    return undefined;
  }
  const root = bindings.get(identifierName(object['object']) ?? '');
  const module = nameOrValueOf(object['property']);
  return root === 'root' && isCliModule(module) ? module : undefined;
}

export function cliMemberOf(callee: NodeRecord, bindings: CliBindings): CliMember | undefined {
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  const member = nameOrValueOf(callee['property']);
  if (member === undefined) return undefined;
  const module =
    moduleOfObject(callee['object'], bindings) ?? qualifiedModule(callee['object'], bindings);
  return module === undefined ? undefined : { module, member };
}

export function cliCallMember(node: NodeRecord, bindings: CliBindings): CliMember | undefined {
  if (node['type'] !== 'CallExpression' || !isRecord(node['callee'])) return undefined;
  return cliMemberOf(node['callee'], bindings);
}

export function argumentsOf(node: NodeRecord): readonly NodeRecord[] {
  return nodesOf(node['arguments']);
}

export function textOf(scope: TreeScope, node: NodeRecord): string {
  const [start, end] = rangeOf(node);
  return scope.text.slice(start, end);
}

export function markBad(scope: TreeScope, node: NodeRecord): void {
  scope.bad.push(node);
}

export function markUsed(scope: TreeScope, node: NodeRecord): void {
  scope.consumed.add(node);
}

const VALUE_TS_TYPES: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'TSInstantiationExpression',
  'TSParameterProperty',
  'TSExportAssignment',
]);

function inTypePosition(node: NodeRecord): boolean {
  let current = parentOf(node);
  while (current !== undefined) {
    const type = String(current['type']);
    if (type.startsWith('TS') && !VALUE_TS_TYPES.has(type)) return true;
    current = parentOf(current);
  }
  return false;
}

export function isReference(node: NodeRecord): boolean {
  if (inTypePosition(node)) return false;
  const parent = node['parent'];
  return !isRecord(parent) || !isNonReference(node, parent);
}

function isNonReference(node: NodeRecord, parent: NodeRecord): boolean {
  if (parent['type'] === 'VariableDeclarator') return parent['id'] === node;
  if (String(parent['type']).startsWith('Import') && String(parent['type']).endsWith('Specifier')) {
    return true;
  }
  if (parent['type'] === 'Property') return parent['key'] === node && parent['value'] !== node;
  return parent['type'] === 'MemberExpression' && parent['property'] === node;
}
