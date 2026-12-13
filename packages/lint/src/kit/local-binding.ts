import type { Context } from '@oxlint/plugins';
import { isRecord, nodesOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { visibleVariable } from './core-callee.ts';
import type { ScopeVariable } from './core-callee.ts';
import { scopeOf } from './imports.ts';

export interface LocalBinding {
  readonly kind: 'local';
  readonly owner: NodeRecord;
  readonly value: NodeRecord;
}

export type BindingOf = LocalBinding | { readonly kind: 'unbound' } | { readonly kind: 'unknown' };

const UNBOUND: BindingOf = Object.freeze({ kind: 'unbound' });

const UNKNOWN: BindingOf = Object.freeze({ kind: 'unknown' });

const VALUE_DEFINITIONS: ReadonlySet<string> = new Set(['ClassName', 'FunctionName', 'Variable']);

const ERASED_WRAPPERS: ReadonlySet<string> = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSInstantiationExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

export function unwrapped(node: unknown): NodeRecord | undefined {
  let current = node;
  while (isRecord(current) && ERASED_WRAPPERS.has(String(current['type']))) {
    current = current['expression'];
  }
  return isRecord(current) ? current : undefined;
}

export function nodeKey(node: NodeRecord): string {
  const [start, end] = rangeOf(node);
  return `${String(node['type'])}:${String(start)}:${String(end)}`;
}

function isSignature(node: NodeRecord): boolean {
  const type = node['type'];
  return (
    type === 'TSDeclareFunction' || (type === 'FunctionDeclaration' && !isRecord(node['body']))
  );
}

function valueDefinitionsOf(variable: ScopeVariable): readonly NodeRecord[] {
  return variable.defs.flatMap((definition) => {
    const node: unknown = definition.node;
    return VALUE_DEFINITIONS.has(definition.type) && isRecord(node) && !isSignature(node)
      ? [node]
      : [];
  });
}

function constDeclarator(declarator: NodeRecord): LocalBinding | undefined {
  const declaration = declarator['parent'];
  const id = declarator['id'];
  if (!isRecord(declaration) || declaration['kind'] !== 'const') return undefined;
  if (!isRecord(id) || id['type'] !== 'Identifier') return undefined;
  const value = unwrapped(declarator['init']);
  return value === undefined ? undefined : { kind: 'local', owner: declarator, value };
}

function classBinding(declaration: NodeRecord): LocalBinding | undefined {
  return declaration['declare'] === true
    ? undefined
    : { kind: 'local', owner: declaration, value: declaration };
}

function functionBinding(declaration: NodeRecord): LocalBinding {
  return { kind: 'local', owner: declaration, value: declaration };
}

function bindingOfDefinition(node: NodeRecord): LocalBinding | undefined {
  switch (node['type']) {
    case 'ClassDeclaration':
      return classBinding(node);
    case 'FunctionDeclaration':
      return functionBinding(node);
    case 'VariableDeclarator':
      return constDeclarator(node);
    default:
      return undefined;
  }
}

export function bindingOf(context: Context, identifier: NodeRecord): BindingOf {
  const variable = visibleVariable(scopeOf(context, identifier), String(identifier['name']));
  if (variable === undefined || variable.defs.length === 0) return UNBOUND;
  const definitions = valueDefinitionsOf(variable);
  const [only] = definitions;
  if (only === undefined || definitions.length !== 1) return UNKNOWN;
  return bindingOfDefinition(only) ?? UNKNOWN;
}

export function localBindingOf(context: Context, node: unknown): LocalBinding | undefined {
  const target = unwrapped(node);
  if (target?.['type'] !== 'Identifier') return undefined;
  const binding = bindingOf(context, target);
  return binding.kind === 'local' ? binding : undefined;
}

export function membersOf(body: unknown): readonly NodeRecord[] {
  return isRecord(body) ? nodesOf(body['body']) : [];
}
