import type { Context, SourceCode } from '@oxlint/plugins';
import { asRecord, identifierName, isHostNode, nodesOf, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { writtenApartFromDeclaration } from './core-callee.ts';
import { keyName } from './failure-provenance.ts';
import { declaredVariablesAt } from './node-guards.ts';
import {
  GLOBAL_BLOCK,
  GLOBAL_PATH,
  bindsAround,
  dottedIndex,
  isTypeOnlyNamespace,
} from './namespace-visibility.ts';

export interface GlobalRoot {
  readonly node: NodeRecord;
  readonly global: string;
}

export type GlobalScope = NonNullable<Context['sourceCode']['scopeManager']['globalScope']>;

export const GLOBAL_HOLDERS: ReadonlySet<string> = new Set(['globalThis', 'self']);

const TYPE_ONLY_DEFINITION = 'Type';

const NAMESPACE_DEFINITION = 'TSModuleName';

const MODULE_SCOPE = 'module';

const NAMESPACE_SCOPE = 'tsModule';

export const ERASED_WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

type Scope = GlobalScope['childScopes'][number];
type Variable = GlobalScope['variables'][number];
type Definition = Variable['defs'][number];

function isNamespace(definition: Definition): boolean {
  const kind: string = definition.type;
  return kind === NAMESPACE_DEFINITION;
}

export function isErased(definition: Definition): boolean {
  const kind: string = definition.type;
  if (kind === TYPE_ONLY_DEFINITION) return true;
  return (
    isNamespace(definition) &&
    isHostNode(definition.node) &&
    isTypeOnlyNamespace(asRecord(definition.node))
  );
}

function topLevelVariables(globalScope: GlobalScope): readonly Variable[] {
  const modules = globalScope.childScopes.filter((scope) => scope.type === MODULE_SCOPE);
  return [globalScope, ...modules].flatMap((scope) => scope.variables);
}

function augmentedValues(scope: Scope): readonly string[] {
  return scope.childScopes.flatMap((child) => {
    const type: string = child.type;
    if (type !== MODULE_SCOPE && type !== NAMESPACE_SCOPE) return [];
    const block = asRecord(child.block);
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
  const isModule = globalScope.childScopes.some((scope) => scope.type === MODULE_SCOPE);
  const dotted = dottedIndex(asRecord(globalScope.block), isModule ? [GLOBAL_PATH] : []);
  const references = [
    ...globalScope.through,
    ...topLevelVariables(globalScope)
      .filter((variable) => meansRealGlobal(variable, augmented))
      .flatMap((variable) => variable.references),
  ];
  return references.flatMap((reference) => {
    const identifier = asRecord(reference.identifier);
    const root = rootOf(identifier, names);
    return root === undefined || bindsAround(dotted, identifier, String(identifier['name']))
      ? []
      : [root];
  });
}

export function chainResult(node: NodeRecord): NodeRecord {
  const parent = parentOf(node);
  return parent?.['type'] === 'ChainExpression' && parent['expression'] === node ? parent : node;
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

function variableOfConstDeclarator(
  sourceCode: SourceCode,
  declarator: NodeRecord,
): Variable | undefined {
  const name = identifierName(declarator['id']);
  if (name === undefined) return undefined;
  const [variable] = declaredVariablesAt(sourceCode, declarator);
  if (variable?.name !== name) return undefined;
  return writtenApartFromDeclaration(variable) ? undefined : variable;
}

function constAliasOf(sourceCode: SourceCode, node: NodeRecord): Variable | undefined {
  const initializer = unwrapped(node);
  const declarator = parentOf(initializer);
  if (declarator?.['type'] !== 'VariableDeclarator' || declarator['init'] !== initializer) {
    return undefined;
  }
  const declaration = parentOf(declarator);
  if (declaration?.['type'] !== 'VariableDeclaration' || declaration['kind'] !== 'const') {
    return undefined;
  }
  return variableOfConstDeclarator(sourceCode, declarator);
}

export function withConstAliases(sourceCode: SourceCode, node: NodeRecord): readonly NodeRecord[] {
  const found = new Set<NodeRecord>([node]);
  const candidates = [node];
  for (const candidate of candidates) {
    const variable = constAliasOf(sourceCode, candidate);
    if (variable === undefined) continue;
    for (const reference of variable.references) {
      if (!reference.isRead()) continue;
      const identifier = asRecord(reference.identifier);
      if (found.has(identifier)) continue;
      found.add(identifier);
      candidates.push(identifier);
    }
  }
  return [...found];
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
