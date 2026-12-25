import { identifierName, isRecord, nodesOf, parentOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

export const GLOBAL_BLOCK = 'global';

export const GLOBAL_PATH = '#global';

export interface DottedIndex {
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

export function dottedIndex(program: NodeRecord, globalRoot: readonly string[]): DottedIndex {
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

export function bindsAround(index: DottedIndex, node: NodeRecord, name: string): boolean {
  for (let block = parentOf(node); block !== undefined; block = parentOf(block)) {
    if (index.local.get(block)?.has(name) === true) return true;
    if (sharesName(index, index.paths.get(block), name)) return true;
  }
  return false;
}

function isTypeOnlyStatement(statement: NodeRecord): boolean {
  switch (statement['type']) {
    case 'TSImportEqualsDeclaration':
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
  if (!isRecord(declaration)) return exportKind === 'type';
  return declaration['type'] !== 'TSImportEqualsDeclaration' && isTypeOnlyStatement(declaration);
}

export function isTypeOnlyNamespace(namespace: NodeRecord): boolean {
  const { body } = namespace;
  return isRecord(body) && nodesOf(body['body']).every(isTypeOnlyStatement);
}
