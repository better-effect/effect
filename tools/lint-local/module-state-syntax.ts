import type { ESTree } from '@oxlint/plugins';

export const BUILT_IN_NAMES: readonly string[] = Object.freeze([
  'Object',
  'Symbol',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

export const GLOBAL_OBJECT_NAME = 'globalThis';

export const FREEZE_CALLEE = 'Object.freeze';

export const TRANSPARENT_WRAPPERS: readonly string[] = Object.freeze([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'ParenthesizedExpression',
]);

export function isNode(value: unknown): value is ESTree.Node {
  return typeof value === 'object' && value !== null && 'type' in value;
}

export function unwrap(node: ESTree.Node): ESTree.Node {
  const inner: unknown = TRANSPARENT_WRAPPERS.includes(node.type)
    ? Reflect.get(node, 'expression')
    : undefined;
  return isNode(inner) ? unwrap(inner) : node;
}

export function keyOf(
  member: ESTree.MemberExpression,
  property: ESTree.Node = member.property,
): string | undefined {
  if (!member.computed) return property.type === 'Identifier' ? property.name : undefined;
  return property.type === 'Literal' && typeof property.value === 'string'
    ? property.value
    : undefined;
}

export function isGlobalObject(node: ESTree.Node, bound: ReadonlySet<string>): boolean {
  const target = unwrap(node);
  return (
    target.type === 'Identifier' && target.name === GLOBAL_OBJECT_NAME && !bound.has(target.name)
  );
}

export function builtInReference(
  node: ESTree.Node,
  bound: ReadonlySet<string>,
): string | undefined {
  const target = unwrap(node);
  let name: string | undefined;
  if (target.type === 'Identifier' && !bound.has(target.name)) name = target.name;
  if (target.type === 'MemberExpression' && isGlobalObject(target.object, bound)) {
    name = keyOf(target);
  }
  return name !== undefined && BUILT_IN_NAMES.includes(name) ? name : undefined;
}

export function builtInCallee(callee: ESTree.Node, bound: ReadonlySet<string>): string | undefined {
  const direct = builtInReference(callee, bound);
  if (direct !== undefined) return direct;
  const member = unwrap(callee);
  if (member.type !== 'MemberExpression') return undefined;
  const owner = builtInReference(member.object, bound);
  const key = keyOf(member);
  return owner === undefined || key === undefined ? undefined : `${owner}.${key}`;
}
