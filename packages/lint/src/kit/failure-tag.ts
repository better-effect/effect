import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, parentOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isBeCall } from './better-effect-imports.ts';
import type { BeName } from './better-effect-imports.ts';

/** Property keys that carry a failure's tag: the H7 `name` first, and `_tag` so code not yet migrated is still seen (DL-58, D-H7-04). One switch point (LB-03). */
export const FAILURE_TAG_KEYS: readonly string[] = ['name', '_tag'];

/** Key the autofixes still emit. Stays `_tag` until each rule's own PR switches its fix output to `name` (T-1122…T-1129). */
export const FIX_TAG_KEY = '_tag';

/** A class that extends core `Tagged('T')` (with or without the trailing call). */
export interface TaggedClass {
  readonly className: string;
  /** The tag string, or undefined when it is not a string literal. */
  readonly tag: string | undefined;
  readonly node: NodeRecord;
  readonly tagNode: NodeRecord | undefined;
}

/**
 * The `Tagged('T')` call of a class heritage, or undefined. Both forms count: the canonical
 * `class X extends Tagged('T')<F> {}` (the heritage is the call) and `class X extends Tagged('T')<F>() {}`
 * (the heritage is a call on it).
 */
export function taggedHeritage(
  cls: NodeRecord,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): NodeRecord | undefined {
  const superClass = cls['superClass'];
  if (!isRecord(superClass) || superClass['type'] !== 'CallExpression') return undefined;
  if (isBeCall(superClass, names, namespaces, 'core', 'Tagged')) return superClass;
  const factory = superClass['callee'];
  return isBeCall(factory, names, namespaces, 'core', 'Tagged') && isRecord(factory)
    ? factory
    : undefined;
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

/** Class declarations and class expressions bound to a const that extend core `Tagged('T')`, in source order. */
export function taggedClasses(
  program: Node,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): readonly TaggedClass[] {
  const found: TaggedClass[] = [];
  function visit(node: NodeRecord): void {
    let entry: TaggedClass | undefined;
    if (node['type'] === 'ClassDeclaration') {
      const id = node['id'];
      if (isRecord(id) && typeof id['name'] === 'string') {
        entry = describeClass(id['name'], node, names, namespaces);
      }
    } else if (node['type'] === 'ClassExpression') {
      const declarator = parentOf(node);
      const declaration = declarator === undefined ? undefined : parentOf(declarator);
      const id = declarator?.['id'];
      if (
        declarator?.['type'] === 'VariableDeclarator' &&
        declarator['init'] === node &&
        declaration?.['kind'] === 'const' &&
        isRecord(id) &&
        id['type'] === 'Identifier'
      ) {
        entry = describeClass(String(id['name']), node, names, namespaces);
      }
    }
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
