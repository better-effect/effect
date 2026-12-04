import type { Context } from '@oxlint/plugins';
import { identifierName, isRecord, parentOf, stringTextOf } from './ast.ts';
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

const GLOBAL_PATH = '#global';

interface DottedIndex {
  readonly local: Map<NodeRecord, Set<string>>;
  readonly shared: Map<string, Set<string>>;
  readonly aliases: Map<string, Set<string>>;
  readonly paths: Map<NodeRecord, readonly string[]>;
}

function dottedRoot(id: unknown): string | undefined {
  if (!isRecord(id) || id['type'] !== 'TSQualifiedName' || !isRecord(id['left'])) return undefined;
  return identifierName(id['left']) ?? dottedRoot(id['left']);
}

function namesOfId(id: unknown): readonly string[] {
  if (!isRecord(id)) return [];
  if (id['type'] === 'TSQualifiedName')
    return [...namesOfId(id['left']), ...namesOfId(id['right'])];
  return [identifierName(id) ?? `"${String(id['value'])}"`];
}

function namespaceOf(statement: NodeRecord): NodeRecord | undefined {
  const node =
    statement['type'] === 'ExportNamedDeclaration' ? statement['declaration'] : statement;
  return isRecord(node) && node['type'] === 'TSModuleDeclaration' ? node : undefined;
}

function itemsOf(node: NodeRecord): readonly NodeRecord[] {
  const body = node['body'];
  return isRecord(body) ? nodesOf(body['body']) : [];
}

type ExportList = ReadonlyMap<string, readonly string[]>;

function exportListOf(list: readonly NodeRecord[]): ExportList | undefined {
  const lists = list.filter(
    (statement) =>
      statement['type'] === 'ExportNamedDeclaration' && !isRecord(statement['declaration']),
  );
  if (lists.length === 0) return undefined;
  const exported = new Map<string, string[]>();
  for (const specifier of lists.flatMap((statement) => nodesOf(statement['specifiers']))) {
    const local = identifierName(specifier['local']);
    const name = identifierName(specifier['exported']) ?? stringTextOf(specifier['exported']);
    if (local === undefined || name === undefined) continue;
    exported.set(local, [...(exported.get(local) ?? []), name]);
  }
  return exported;
}

function spellingsOf(
  statement: NodeRecord,
  name: string,
  ambient: boolean,
  listed: ExportList | undefined,
): readonly string[] {
  if (statement['type'] === 'ExportNamedDeclaration') return [name];
  if (!ambient) return [];
  return listed === undefined ? [name] : (listed.get(name) ?? []);
}

function sharedNames(
  statement: NodeRecord,
  first: string,
  root: string | undefined,
  listed: ExportList | undefined,
): readonly string[] {
  if (root === undefined) return [];
  if (statement['type'] === 'ExportNamedDeclaration' || listed === undefined) return [root];
  return listed.get(first) ?? [];
}

function addName<Key>(names: Map<Key, Set<string>>, key: Key, name: string): void {
  const known = names.get(key);
  if (known === undefined) names.set(key, new Set([name]));
  else known.add(name);
}

function dottedIndex(program: NodeRecord, globalRoot: readonly string[]): DottedIndex {
  const index: DottedIndex = {
    local: new Map(),
    shared: new Map(),
    aliases: new Map(),
    paths: new Map(),
  };
  const marks = new Map<NodeRecord, number>();
  const markOf = (block: NodeRecord): number => {
    const mark = marks.get(block) ?? marks.size;
    marks.set(block, mark);
    return mark;
  };
  const share = (
    path: readonly string[],
    statement: NodeRecord,
    node: NodeRecord,
    spellings: readonly string[],
    listed: ExportList | undefined,
  ): void => {
    const [first = ''] = namesOfId(node['id']);
    const root = isTypeOnlyNamespace(node) ? undefined : dottedRoot(node['id']);
    for (const name of sharedNames(
      statement,
      first,
      spellings.length > 0 ? root : undefined,
      listed,
    )) {
      addName(index.shared, path.join('.'), name);
    }
  };
  const visit = (
    statement: NodeRecord,
    node: NodeRecord,
    block: NodeRecord,
    path: readonly string[],
    ambient: boolean,
    listed: ExportList | undefined,
  ): void => {
    const [first = '', ...rest] = namesOfId(node['id']);
    const spellings = spellingsOf(statement, first, ambient, listed);
    const root = isTypeOnlyNamespace(node) ? undefined : dottedRoot(node['id']);
    if (root !== undefined) addName(index.local, block, root);
    share(path, statement, node, spellings, listed);
    const merges = path.length === 0 || spellings.includes(first);
    const head = merges ? first : `${first}#${String(markOf(block))}`;
    const inner = [...path, head, ...rest];
    const body = node['body'];
    if (!isRecord(body)) return;
    const items = nodesOf(body['body']);
    const nested = ambient || node['declare'] === true;
    index.paths.set(body, inner);
    for (const spelling of spellings.filter((candidate) => candidate !== first)) {
      addName(index.aliases, [...path, spelling, ...rest].join('.'), inner.join('.'));
    }
    scan(items, body, inner, nested);
  };
  const scan = (
    list: readonly NodeRecord[],
    block: NodeRecord,
    path: readonly string[],
    ambient: boolean,
  ): void => {
    const listed = exportListOf(list);
    for (const statement of list) {
      const node = namespaceOf(statement);
      if (node === undefined) continue;
      if (node['kind'] === GLOBAL_BLOCK) scan(itemsOf(node), program, globalRoot, true);
      else visit(statement, node, block, path, ambient, listed);
    }
  };
  scan(nodesOf(program['body']), program, [], false);
  return index;
}

function withAliases(
  aliases: ReadonlyMap<string, ReadonlySet<string>>,
  into: Set<string>,
  key: string,
): void {
  const pending = [key];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (into.has(next)) continue;
    into.add(next);
    pending.push(...(aliases.get(next) ?? []));
  }
}

function sharesName(
  index: DottedIndex,
  path: readonly string[] | undefined,
  name: string,
): boolean {
  let keys: ReadonlySet<string> = new Set(['']);
  for (const segment of path ?? []) {
    const next = new Set<string>();
    for (const key of keys) {
      withAliases(index.aliases, next, key === '' ? segment : `${key}.${segment}`);
    }
    if ([...next].some((key) => index.shared.get(key)?.has(name) === true)) return true;
    keys = next;
  }
  return false;
}

function bindsAround(index: DottedIndex, node: NodeRecord, name: string): boolean {
  for (let block = parentOf(node); block !== undefined; block = parentOf(block)) {
    if (index.local.get(block)?.has(name) === true) return true;
    if (sharesName(index, index.paths.get(block), name)) return true;
  }
  return false;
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
  const dotted = dottedIndex(
    globalScope.block as unknown as NodeRecord,
    isModule ? [GLOBAL_PATH] : [],
  );
  const references = [
    ...globalScope.through,
    ...topLevelVariables(globalScope)
      .filter((variable) => meansRealGlobal(variable, augmented))
      .flatMap((variable) => variable.references),
  ];
  return references.flatMap((reference) => {
    const identifier = reference.identifier as unknown as NodeRecord;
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
