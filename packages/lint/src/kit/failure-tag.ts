import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, parentOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isBeCall } from './better-effect-imports.ts';
import type { BeName } from './better-effect-imports.ts';

/** Property keys that carry a failure's tag: the H7 `name` first, and `_tag` so code not yet migrated is still seen (DL-58, D-H7-04). One switch point (LB-03). */
export const FAILURE_TAG_KEYS: readonly string[] = ['name', '_tag'];

/** A class that extends core `NamedError('T')` (with or without the trailing call). */
export interface TaggedClass {
  readonly className: string;
  /** The tag string, or undefined when it is not a string literal. */
  readonly tag: string | undefined;
  readonly node: NodeRecord;
  readonly tagNode: NodeRecord | undefined;
}

/**
 * The `NamedError('T')` call of a class heritage, or undefined. Both forms count: the canonical
 * `class X extends NamedError('T')<F> {}` (the heritage is the call) and `class X extends NamedError('T')<F>() {}`
 * (the heritage is a call on it).
 */
/** True for a call of core `NamedError`, or of its old name `Tagged` (readers accept both for one release, DL-123). */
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
  const first: unknown = Array.isArray(args) ? (args as readonly unknown[])[0] : undefined;
  const tagNode = isRecord(first) ? first : undefined;
  return { className, tag: stringTextOf(first), node: cls, tagNode };
}

/** Name a class is known by: its own id (declaration) or the `const` it initialises (expression). */
function classNameOf(node: NodeRecord): string | undefined {
  if (node['type'] === 'ClassDeclaration') {
    const id = node['id'];
    return isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
  }
  return node['type'] === 'ClassExpression' ? constNameOf(node) : undefined;
}

/** Name of the `const` a class expression initialises. */
function constNameOf(node: NodeRecord): string | undefined {
  const declarator = parentOf(node);
  const declaration = declarator === undefined ? undefined : parentOf(declarator);
  const id = declarator?.['id'];
  if (declarator?.['type'] !== 'VariableDeclarator' || declarator['init'] !== node)
    return undefined;
  if (declaration?.['kind'] !== 'const') return undefined;
  return isRecord(id) && id['type'] === 'Identifier' ? String(id['name']) : undefined;
}

/** Class declarations and class expressions bound to a const that extend core `NamedError('T')`, in source order. */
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

/** True for a member expression that reads a tag key (`e._tag`, `e['_tag']`). */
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
