import { isArray } from '@better-effect/kernel/guards';
import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, parentOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isBeCall } from './better-effect-imports.ts';
import type { BeName } from './better-effect-imports.ts';

export const FAILURE_TAG_KEYS: readonly string[] = Object.freeze(['name', '_tag']);

export interface TaggedClass {
  readonly className: string;
  readonly tag: string | undefined;
  readonly node: NodeRecord;
  readonly tagNode: NodeRecord | undefined;
}

export function isDeadlockName(name: string): boolean {
  return /deadlock|serializ/i.test(name);
}

export function isNamedErrorCall(
  node: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): boolean {
  return (
    isBeCall(node, names, namespaces, 'core', 'NamedError') ||
    isBeCall(node, names, namespaces, 'core', 'Tagged')
  );
}

export function taggedHeritage(
  cls: NodeRecord,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): NodeRecord | undefined {
  const superClass = cls['superClass'];
  if (!isRecord(superClass) || superClass['type'] !== 'CallExpression') return undefined;
  if (isNamedErrorCall(superClass, names, namespaces)) return superClass;
  const factory = superClass['callee'];
  return isNamedErrorCall(factory, names, namespaces) && isRecord(factory) ? factory : undefined;
}

function describeClass(
  className: string,
  cls: NodeRecord,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): TaggedClass | undefined {
  const call = taggedHeritage(cls, names, namespaces);
  if (call === undefined) return undefined;
  const args = call['arguments'];
  const first: unknown = isArray(args) ? args[0] : undefined;
  const tagNode = isRecord(first) ? first : undefined;
  return { className, tag: stringTextOf(first), node: cls, tagNode };
}

function classNameOf(node: NodeRecord): string | undefined {
  if (node['type'] === 'ClassDeclaration') {
    const id = node['id'];
    return isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
  }
  return node['type'] === 'ClassExpression' ? constNameOf(node) : undefined;
}

function constNameOf(node: NodeRecord): string | undefined {
  const declarator = parentOf(node);
  const declaration = declarator === undefined ? undefined : parentOf(declarator);
  const id = declarator?.['id'];
  if (declarator?.['type'] !== 'VariableDeclarator' || declarator['init'] !== node)
    return undefined;
  if (declaration?.['kind'] !== 'const') return undefined;
  return isRecord(id) && id['type'] === 'Identifier' ? String(id['name']) : undefined;
}

export function taggedClasses(
  program: Node,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): readonly TaggedClass[] {
  const found: TaggedClass[] = [];
  function visit(node: NodeRecord): void {
    const className = classNameOf(node);
    const entry =
      className === undefined ? undefined : describeClass(className, node, names, namespaces);
    if (entry !== undefined) found.push(entry);
    for (const child of childNodes(node)) visit(child);
  }
  visit(asRecord(program));
  return found;
}

export function isTagRead(member: NodeRecord): boolean {
  if (member['type'] !== 'MemberExpression') return false;
  const property = member['property'];
  if (!isRecord(property)) return false;
  if (member['computed'] === true) {
    return (
      property['type'] === 'Literal' &&
      typeof property['value'] === 'string' &&
      FAILURE_TAG_KEYS.includes(property['value'])
    );
  }
  return property['type'] === 'Identifier' && FAILURE_TAG_KEYS.includes(String(property['name']));
}
