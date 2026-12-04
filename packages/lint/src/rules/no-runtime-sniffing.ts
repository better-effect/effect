import type { Context } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, parentOf, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { keyName } from '../kit/failure-provenance.ts';
import { messagesOf } from '../catalogue.ts';

/** Per global, the members whose value is the name or version of the runtime (PC-011). */
export const SNIFFED_MEMBERS: ReadonlyMap<string, readonly string[]> = new Map([
  ['process', ['version', 'versions', 'release']],
  ['navigator', ['userAgent', 'userAgentData']],
  ['Deno', ['version']],
  ['Bun', ['version']],
]);

/** The globals that hold the other globals as members. */
const HOLDERS: ReadonlySet<string> = new Set(['globalThis', 'self']);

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
const ERASED_WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

type GlobalScope = NonNullable<Context['sourceCode']['scopeManager']['globalScope']>;
type Scope = GlobalScope['childScopes'][number];
type Variable = GlobalScope['variables'][number];
type Definition = Variable['defs'][number];

/** A read of a sniffed member: the node to report and the `global.member` text that names it. */
interface SniffedAccess {
  readonly member: NodeRecord;
  readonly name: string;
}

/** An expression whose value is a sniffed global, such as `process` or `globalThis.process`. */
interface SniffedRoot {
  readonly node: NodeRecord;
  readonly global: string;
}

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

/**
 * True when no source declaration binds the top-level variable as a value. A namespace of types takes
 * the references of its name, so a value that `declare global` gives that name has to be looked up.
 */
function meansRealGlobal(variable: Variable, augmented: ReadonlySet<string>): boolean {
  if (!variable.defs.every(isErased)) return false;
  return !(variable.defs.some(isNamespace) && augmented.has(variable.name));
}

/**
 * The identifiers that mean a sniffed global or a holder itself: the reference is unresolved, or it
 * resolves to a top-level variable that no source declaration binds as a value (a lib or configured
 * global, also when the file adds an interface, a type alias or a namespace of types of that name).
 */
function globalIdentifiers(globalScope: GlobalScope): ReadonlySet<NodeRecord> {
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
  return new Set(
    references
      .map((reference) => reference.identifier as unknown as NodeRecord)
      .filter((identifier) => {
        const name = String(identifier['name']);
        const sniffed = SNIFFED_MEMBERS.has(name) || HOLDERS.has(name);
        return sniffed && !bindsAround(dotted, identifier, name);
      }),
  );
}

/** A sniffed global is its own root; a holder gives the member access that names one, optional or not. */
function sniffedRoot(identifier: NodeRecord): SniffedRoot | undefined {
  const name = String(identifier['name']);
  if (SNIFFED_MEMBERS.has(name)) return { node: identifier, global: name };
  const member = parentOf(identifier);
  if (member?.['type'] !== 'MemberExpression' || member['object'] !== identifier) return undefined;
  const global = keyName(member);
  return global !== undefined && SNIFFED_MEMBERS.has(global) ? { node: member, global } : undefined;
}

/** The read of `key` from `global` at `node`, when that member is a sniffed one. */
function sniffedRead(
  global: string,
  key: string | undefined,
  node: NodeRecord,
): SniffedAccess | undefined {
  if (key === undefined || SNIFFED_MEMBERS.get(global)?.includes(key) !== true) return undefined;
  return { member: node, name: `${global}.${key}` };
}

/** The chain expression that wraps `node` as its whole result (an optional link elsewhere in the chain), or `node`. */
function chainResult(node: NodeRecord): NodeRecord {
  const parent = parentOf(node);
  return parent?.['type'] === 'ChainExpression' && parent['expression'] === node ? parent : node;
}

/** The access made directly on the root; an optional access is not one (Q89.5), nor is an unknown key. */
function sniffedAccess({ node, global }: SniffedRoot): SniffedAccess | undefined {
  const holder = chainResult(node);
  const member = parentOf(holder);
  if (member?.['type'] !== 'MemberExpression' || member['object'] !== holder) return undefined;
  return member['optional'] === true ? undefined : sniffedRead(global, keyName(member), member);
}

/** The object pattern that takes its properties from `node`, in a declaration or a plain assignment. */
function patternReading(root: NodeRecord): NodeRecord | undefined {
  const node = chainResult(root);
  const parent = parentOf(node);
  let pattern: unknown;
  if (parent?.['type'] === 'VariableDeclarator' && parent['init'] === node) pattern = parent['id'];
  if (parent?.['type'] === 'AssignmentExpression' && parent['right'] === node) {
    pattern = parent['operator'] === '=' ? parent['left'] : undefined;
  }
  return isRecord(pattern) && pattern['type'] === 'ObjectPattern' ? pattern : undefined;
}

/** The text of a property key the source spells out: a name, or a literal in or outside brackets. */
function patternKey(property: NodeRecord): string | undefined {
  const { key, computed } = property;
  return (computed === true ? undefined : identifierName(key)) ?? stringTextOf(key);
}

/** The nodes of a child list such as the properties of a pattern; none when there is no list. */
function nodesOf(list: unknown): readonly NodeRecord[] {
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

/** The sniffed members that destructuring takes from the root, each reported on its property. */
function destructuredReads({ node, global }: SniffedRoot): readonly SniffedAccess[] {
  return nodesOf(patternReading(node)?.['properties'])
    .filter((property) => property['type'] === 'Property')
    .flatMap((property) => sniffedRead(global, patternKey(property), property) ?? []);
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
function isWriteOnly(member: NodeRecord): boolean {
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

/** Every read of a sniffed member that starts at the global or holder `identifier`. */
function readsFrom(identifier: NodeRecord): readonly SniffedAccess[] {
  const root = sniffedRoot(identifier);
  if (root === undefined) return [];
  const access = sniffedAccess(root);
  const direct = access === undefined || isWriteOnly(access.member) ? [] : [access];
  return [...direct, ...destructuredReads(root)];
}

/** Reports source that reads the name or version of the runtime instead of testing for a feature (PC-011). */
export const noRuntimeSniffingRule: YagniRule = defineYagniRule({
  name: 'no-runtime-sniffing',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description: 'Report reads of the runtime name or version; test for the feature instead.',
    },
    messages: messagesOf('no-runtime-sniffing'),
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(): void {
      const { globalScope } = context.sourceCode.scopeManager;
      if (globalScope === null) return;
      for (const access of [...globalIdentifiers(globalScope)].flatMap(readsFrom)) {
        context.report({
          node: asNode(access.member),
          messageId: 'runtimeSniffing',
          data: { name: access.name },
        });
      }
    },
  }),
});
