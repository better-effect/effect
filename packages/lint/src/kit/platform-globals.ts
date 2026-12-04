import type { Context } from '@oxlint/plugins';
import { isRecord, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { keyName } from './failure-provenance.ts';

export interface GlobalRoot {
  readonly node: NodeRecord;
  readonly global: string;
}

export type GlobalScope = NonNullable<Context['sourceCode']['scopeManager']['globalScope']>;

/** The globals that hold the other globals as members. */
export const GLOBAL_HOLDERS: ReadonlySet<string> = new Set(['globalThis', 'self']);

/**
 * The scope definition kind of an interface or a type alias: it is erased and binds no value. Typed as
 * a string, because the scope types of the plugin API do not list the TypeScript definition kinds.
 */
const TYPE_ONLY_DEFINITION: string = 'Type';

/** The scope definition kind of a namespace: it is erased only when its body declares no value. */
const NAMESPACE_DEFINITION: string = 'TSModuleName';

/** The kind of the scope that holds the top level of a module, below the global scope. */
const MODULE_SCOPE = 'module';

/** The kind of the scope of a namespace, a `declare module` or a `declare global` block. */
const NAMESPACE_SCOPE = 'tsModule';

/** The `kind` of the node of a `declare global` block. */
const GLOBAL_BLOCK = 'global';

/** TypeScript syntax that is erased and leaves its operand the same place to read, write or delete. */
export const ERASED_WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

type Scope = GlobalScope['childScopes'][number];
type Variable = GlobalScope['variables'][number];
type Definition = Variable['defs'][number];

/** True when one statement of a namespace body declares only types. */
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

/** True for the export of a type declaration, and for a list of names exported as types. */
function isTypeOnlyExport(statement: NodeRecord): boolean {
  const { declaration, exportKind } = statement;
  return isRecord(declaration) ? isTypeOnlyStatement(declaration) : exportKind === 'type';
}

/** True when the body of the namespace declares no value; an empty body does not. */
function isTypeOnlyNamespace(namespace: NodeRecord): boolean {
  const { body } = namespace;
  return isRecord(body) && nodesOf(body['body']).every(isTypeOnlyStatement);
}

/** True for the definition of a name by a namespace. */
function isNamespace(definition: Definition): boolean {
  const kind: string = definition.type;
  return kind === NAMESPACE_DEFINITION;
}

/** True when the declaration leaves nothing at run time, so the name still means what it meant. */
function isErased(definition: Definition): boolean {
  const kind: string = definition.type;
  if (kind === TYPE_ONLY_DEFINITION) return true;
  return isNamespace(definition) && isTypeOnlyNamespace(definition.node as unknown as NodeRecord);
}

/** The variables of the top level of the file: those of the global scope and of a module scope. */
function topLevelVariables(globalScope: GlobalScope): readonly Variable[] {
  const modules = globalScope.childScopes.filter((scope) => scope.type === MODULE_SCOPE);
  return [globalScope, ...modules].flatMap((scope) => scope.variables);
}

/** The names that a `declare global` block below `scope` binds as a value. */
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

/**
 * True when no source declaration binds the top-level variable as a value. A namespace of types takes
 * the references of its name, so a value that `declare global` gives that name has to be looked up.
 */
function meansRealGlobal(variable: Variable, augmented: ReadonlySet<string>): boolean {
  if (!variable.defs.every(isErased)) return false;
  return !(variable.defs.some(isNamespace) && augmented.has(variable.name));
}

function rootOf(identifier: NodeRecord, names: ReadonlySet<string>): GlobalRoot | undefined {
  const name = String(identifier['name']);
  if (names.has(name)) return { node: identifier, global: name };
  if (!GLOBAL_HOLDERS.has(name)) return undefined;
  const member = parentOf(identifier);
  if (member?.['type'] !== 'MemberExpression' || member['object'] !== identifier) return undefined;
  const global = keyName(member);
  return global !== undefined && names.has(global) ? { node: member, global } : undefined;
}

/** The expressions that mean a watched global: its bare name, or the member that names it on a global holder. */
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

/** The chain expression that wraps `node` as its whole result (an optional link elsewhere in the chain), or `node`. */
export function chainResult(node: NodeRecord): NodeRecord {
  const parent = parentOf(node);
  return parent?.['type'] === 'ChainExpression' && parent['expression'] === node ? parent : node;
}

/** The nodes of a child list such as the properties of a pattern; none when there is no list. */
export function nodesOf(list: unknown): readonly NodeRecord[] {
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

/** The outermost expression that is still `member` once the types and the chain around it are erased. */
function unwrapped(member: NodeRecord): NodeRecord {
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

/** True when `node` is a direct item of the child list. */
function holds(list: unknown, node: NodeRecord): boolean {
  return nodesOf(list).includes(node);
}

/** True when `parent` only adds a default or a rest to the pattern target `child`. */
function decoratesTarget(parent: NodeRecord, child: NodeRecord): boolean {
  if (parent['type'] === 'AssignmentPattern') return parent['left'] === child;
  return parent['type'] === 'RestElement' && parent['argument'] === child;
}

/** True when a destructuring pattern writes to `operand`; a default and a computed key are reads. */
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

/** True when the access only writes or removes the member, so its value is never read. */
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
