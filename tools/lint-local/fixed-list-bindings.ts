import type { ESTree, Scope, SourceCode, Variable } from '@oxlint/plugins';
import { bare, keyOf } from './fixed-list-syntax.ts';
import {
  BUILT_IN_NAMES,
  builtInReference,
  FREEZE_CALLEE,
  GLOBAL_OBJECT_NAME,
  isGlobalObject,
} from './module-state-syntax.ts';

export type IdentifierNode = Extract<ESTree.Node, { type: 'Identifier' }>;

export interface ImportedName {
  readonly name: string;
  readonly source: string;
  readonly kind: 'named' | 'default' | 'namespace';
}

type Definition = Variable['defs'][number];

const PROMISE_NAME = 'Promise';
const JOIN_METHODS: readonly string[] = Object.freeze(['all', 'allSettled']);
const CONSTANT_NAME = Object.freeze(/^[A-Z][A-Z\d_]*$/u);

function isTypeImport({ node, parent }: Definition): boolean {
  if (node.type === 'ImportSpecifier' && node.importKind === 'type') return true;
  return parent?.type === 'ImportDeclaration' && parent.importKind === 'type';
}

function isValueDefinition(definition: Definition): boolean {
  const kind: string = definition.type;
  return kind !== 'Type' && !isTypeImport(definition);
}

export function definitionOf(variable: Variable | undefined): Definition | undefined {
  return variable?.defs.find((definition) => isValueDefinition(definition));
}

export function variableOf(
  name: string,
  at: ESTree.Node,
  sourceCode: SourceCode,
): Variable | undefined {
  let scope: Scope | null = sourceCode.getScope(at);
  while (scope !== null) {
    const found = scope.set.get(name);
    if (found !== undefined && (found.defs.length === 0 || definitionOf(found) !== undefined)) {
      return found;
    }
    scope = scope.upper;
  }
  return undefined;
}

export function isUnbound(name: string, at: ESTree.Node, sourceCode: SourceCode): boolean {
  return (variableOf(name, at, sourceCode)?.defs.length ?? 0) === 0;
}

export function importOf(node: IdentifierNode, sourceCode: SourceCode): ImportedName | undefined {
  const definition = definitionOf(variableOf(node.name, node, sourceCode));
  if (definition?.type !== 'ImportBinding') return undefined;
  const { node: specifier, parent: declaration } = definition;
  if (declaration?.type !== 'ImportDeclaration') return undefined;
  const source = declaration.source.value;
  if (specifier.type !== 'ImportSpecifier') {
    return {
      name: node.name,
      source,
      kind: specifier.type === 'ImportNamespaceSpecifier' ? 'namespace' : 'default',
    };
  }
  const { imported } = specifier;
  return {
    name: imported.type === 'Identifier' ? imported.name : imported.value,
    source,
    kind: 'named',
  };
}

export function constDeclarator(
  definition: Definition | undefined,
): ESTree.VariableDeclarator | undefined {
  if (definition?.type !== 'Variable') return undefined;
  const { node, parent } = definition;
  if (parent?.type !== 'VariableDeclaration' || parent.kind !== 'const') return undefined;
  return node.type === 'VariableDeclarator' ? node : undefined;
}

function builtInOwner(node: ESTree.Node, bound: ReadonlySet<string>): string | undefined {
  const target = bare(node);
  if (target.type !== 'MemberExpression') return builtInReference(target, bound);
  if (!isGlobalObject(bare(target.object), bound)) return undefined;
  const key = keyOf(target);
  return key !== undefined && BUILT_IN_NAMES.includes(key) ? key : undefined;
}

export function builtInName(callee: ESTree.Node, sourceCode: SourceCode): string {
  const names = [...BUILT_IN_NAMES, GLOBAL_OBJECT_NAME];
  const bound = new Set(names.filter((name) => !isUnbound(name, callee, sourceCode)));
  const direct = builtInOwner(callee, bound);
  if (direct !== undefined) return direct;
  const member = bare(callee);
  if (member.type !== 'MemberExpression') return '';
  const owner = builtInOwner(member.object, bound);
  const key = keyOf(member);
  return owner === undefined || key === undefined ? '' : `${owner}.${key}`;
}

export function isImportedConstant(node: ESTree.Node | undefined, sourceCode: SourceCode): boolean {
  if (node?.type !== 'Identifier') return false;
  const definition = definitionOf(variableOf(node.name, node, sourceCode));
  if (definition?.node.type !== 'ImportSpecifier') return false;
  return CONSTANT_NAME.test(importOf(node, sourceCode)?.name ?? '');
}

export function frozenArgument(node: ESTree.Node, sourceCode: SourceCode): ESTree.Node | undefined {
  if (node.type !== 'CallExpression') return undefined;
  const [argument] = node.arguments;
  if (argument === undefined || argument.type === 'SpreadElement') return undefined;
  return builtInName(node.callee, sourceCode) === FREEZE_CALLEE ? argument : undefined;
}

export function isPromiseAll(callee: ESTree.Node, sourceCode: SourceCode): boolean {
  const member = bare(callee);
  if (member.type !== 'MemberExpression' || keyOf(member) !== 'all') return false;
  return isPromiseJoin(member, sourceCode);
}

export function isPromiseJoin(callee: ESTree.Node, sourceCode: SourceCode): boolean {
  const member = bare(callee);
  if (member.type !== 'MemberExpression') return false;
  if (!JOIN_METHODS.includes(keyOf(member) ?? '')) return false;
  const owner = bare(member.object);
  return (
    owner.type === 'Identifier' &&
    owner.name === PROMISE_NAME &&
    isUnbound(owner.name, owner, sourceCode)
  );
}
