import type { Context } from '@oxlint/plugins';
import { isRecord, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { keyName } from './failure-provenance.ts';

export interface GlobalRoot {
  readonly node: NodeRecord;
  readonly global: string;
}

export type GlobalScope = NonNullable<Context['sourceCode']['scopeManager']['globalScope']>;

export const GLOBAL_HOLDERS: ReadonlySet<string> = new Set(['globalThis', 'self']);

const TYPE_ONLY_DEFINITION: string = 'Type';

const NAMESPACE_DEFINITION: string = 'TSModuleName';

const MODULE_SCOPE = 'module';

const NAMESPACE_SCOPE = 'tsModule';

const GLOBAL_BLOCK = 'global';

export const ERASED_WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

type Scope = GlobalScope['childScopes'][number];
type Variable = GlobalScope['variables'][number];
type Definition = Variable['defs'][number];

function isTypeOnlyStatement(statement: NodeRecord): boolean {
  switch (statement['type']) {
    case 'TSInterfaceDeclaration':
    case 'TSTypeAliasDeclaration':
      return true;
    case 'TSModuleDeclaration':
      return isTypeOnlyNamespace(statement);
    case 'ExportNamedDeclaration':
      return isTypeOnlyExport(statement);
    default:
      return false;
  }
}

function isTypeOnlyExport(statement: NodeRecord): boolean {
  const { declaration, exportKind } = statement;
  return isRecord(declaration) ? isTypeOnlyStatement(declaration) : exportKind === 'type';
}

function isTypeOnlyNamespace(namespace: NodeRecord): boolean {
  const { body } = namespace;
  return isRecord(body) && nodesOf(body['body']).every(isTypeOnlyStatement);
}

function isNamespace(definition: Definition): boolean {
  const kind: string = definition.type;
  return kind === NAMESPACE_DEFINITION;
}

function isErased(definition: Definition): boolean {
  const kind: string = definition.type;
  if (kind === TYPE_ONLY_DEFINITION) return true;
  return isNamespace(definition) && isTypeOnlyNamespace(definition.node as unknown as NodeRecord);
}

function topLevelVariables(globalScope: GlobalScope): readonly Variable[] {
  const modules = globalScope.childScopes.filter((scope) => scope.type === MODULE_SCOPE);
  return [globalScope, ...modules].flatMap((scope) => scope.variables);
}

function augmentedValues(scope: Scope): readonly string[] {
  return scope.childScopes.flatMap((child) => {
    const type: string = child.type;
    if (type !== MODULE_SCOPE && type !== NAMESPACE_SCOPE) return [];
    const block = child.block as unknown as NodeRecord;
    const own = block['kind'] === GLOBAL_BLOCK ? child.variables : [];
    const values = own.filter((variable) => !variable.defs.every(isErased));
    return [...values.map((variable) => variable.name), ...augmentedValues(child)];
  });
}

function meansRealGlobal(variable: Variable, augmented: ReadonlySet<string>): boolean {
  if (!variable.defs.every(isErased)) return false;
  return !(variable.defs.some(isNamespace) && augmented.has(variable.name));
}

function rootOf(identifier: NodeRecord, names: ReadonlySet<string>): GlobalRoot | undefined {
  const name = String(identifier['name']);
  if (names.has(name)) return { node: identifier, global: name };
  if (!GLOBAL_HOLDERS.has(name)) return undefined;
  const member = memberOn(identifier);
  if (member === undefined) return undefined;
  const global = keyName(member);
  return global !== undefined && names.has(global) ? { node: member, global } : undefined;
}

export function globalRoots(
  globalScope: GlobalScope,
  names: ReadonlySet<string>,
): readonly GlobalRoot[] {
  const augmented = new Set(augmentedValues(globalScope));
  const references = [
    ...globalScope.through,
    ...topLevelVariables(globalScope)
      .filter((variable) => meansRealGlobal(variable, augmented))
      .flatMap((variable) => variable.references),
  ];
  return references.flatMap((reference) => {
    const identifier = reference.identifier as unknown as NodeRecord;
    return rootOf(identifier, names) ?? [];
  });
}

export function chainResult(node: NodeRecord): NodeRecord {
  const parent = parentOf(node);
  return parent?.['type'] === 'ChainExpression' && parent['expression'] === node ? parent : node;
}

export function nodesOf(list: unknown): readonly NodeRecord[] {
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

export function unwrapped(member: NodeRecord): NodeRecord {
  let current = member;
  let parent = parentOf(current);
  while (
    parent !== undefined &&
    (ERASED_WRAPPERS.has(String(parent['type'])) || chainResult(current) === parent)
  ) {
    current = parent;
    parent = parentOf(current);
  }
  return current;
}

export function memberOn(root: NodeRecord): NodeRecord | undefined {
  const holder = unwrapped(root);
  const parent = parentOf(holder);
  return parent?.['type'] === 'MemberExpression' && parent['object'] === holder
    ? parent
    : undefined;
}

function holds(list: unknown, node: NodeRecord): boolean {
  return nodesOf(list).includes(node);
}

function decoratesTarget(parent: NodeRecord, child: NodeRecord): boolean {
  if (parent['type'] === 'AssignmentPattern') return parent['left'] === child;
  return parent['type'] === 'RestElement' && parent['argument'] === child;
}

function isPatternTarget(operand: NodeRecord): boolean {
  let current = operand;
  let parent = parentOf(current);
  while (parent !== undefined && decoratesTarget(parent, current)) {
    current = parent;
    parent = parentOf(current);
  }
  if (parent === undefined) return false;
  switch (parent['type']) {
    case 'ArrayPattern':
      return holds(parent['elements'], current);
    case 'Property':
      return parent['value'] === current && parentOf(parent)?.['type'] === 'ObjectPattern';
    case 'ObjectPattern':
      return current['type'] === 'RestElement' && holds(parent['properties'], current);
    default:
      return false;
  }
}

export function isWriteOnly(member: NodeRecord): boolean {
  const operand = unwrapped(member);
  const parent = parentOf(operand);
  if (parent === undefined) return false;
  switch (parent['type']) {
    case 'AssignmentExpression':
      return parent['operator'] === '=' && parent['left'] === operand;
    case 'ForOfStatement':
    case 'ForInStatement':
      return parent['left'] === operand;
    case 'UnaryExpression':
      return parent['operator'] === 'delete' && parent['argument'] === operand;
    default:
      return isPatternTarget(operand);
  }
}
