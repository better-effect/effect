import type { ESTree } from '@oxlint/plugins';
import { TRANSPARENT_WRAPPERS, isNode } from './module-state-syntax.ts';
import { partTypesOf, typeProtection } from './readonly-type.ts';
import type { Hides, PartKey } from './readonly-type.ts';

export type Cover =
  | { readonly kind: 'none' | 'const' | 'deep' }
  | { readonly kind: 'types'; readonly types: readonly ESTree.TSType[] };

export const NO_COVER: Cover = Object.freeze({ kind: 'none' });

export const CONST_COVER: Cover = Object.freeze({ kind: 'const' });

export const DEEP_COVER: Cover = Object.freeze({ kind: 'deep' });

function coverOfTypes(types: readonly ESTree.TSType[], hides: Hides): Cover {
  const levels = types.map((type) => typeProtection(type, hides));
  if (levels.length === 0 || levels.includes('mutable') || levels.includes('unseen')) {
    return NO_COVER;
  }
  return levels.includes('shallow') ? { kind: 'types', types } : DEEP_COVER;
}

export function declaredCover(type: ESTree.TSType, hides: Hides): Cover {
  return coverOfTypes([type], hides);
}

function isConstAssertion(node: ESTree.Node): boolean {
  if (node.type !== 'TSAsExpression' && node.type !== 'TSTypeAssertion') return false;
  const type = node.typeAnnotation;
  return (
    type.type === 'TSTypeReference' &&
    type.typeName.type === 'Identifier' &&
    type.typeName.name === 'const'
  );
}

export function operandCover(cover: Cover): Cover {
  return cover.kind === 'const' ? NO_COVER : cover;
}

export function coverOf(value: ESTree.Node, inherited: Cover): Cover {
  if (!TRANSPARENT_WRAPPERS.includes(value.type)) return inherited;
  const inner: unknown = Reflect.get(value, 'expression');
  if (!isNode(inner)) return inherited;
  if (value.type === 'TSSatisfiesExpression') return coverOf(inner, operandCover(inherited));
  return coverOf(inner, isConstAssertion(value) ? CONST_COVER : inherited);
}

export function holdsValue(cover: Cover): boolean {
  return cover.kind !== 'none';
}

export type Literal = ESTree.ObjectExpression | ESTree.ArrayExpression;

export interface Part {
  readonly node: ESTree.Node;
  readonly key: PartKey;
  readonly spread: boolean;
}

function partOf(node: ESTree.Node, key: PartKey): Part {
  return node.type === 'SpreadElement'
    ? { node: node.argument, key: undefined, spread: true }
    : { node, key, spread: false };
}

function propertyPart(property: ESTree.ObjectExpression['properties'][number]): Part {
  if (property.type === 'SpreadElement') return partOf(property, undefined);
  const { key, computed } = property;
  let name: PartKey;
  if (!computed && key.type === 'Identifier') name = key.name;
  if (key.type === 'Literal') name = String(key.value);
  return { node: property.value, key: name, spread: false };
}

export function partsOf(literal: Literal): readonly Part[] {
  if (literal.type === 'ObjectExpression') return literal.properties.map(propertyPart);
  return literal.elements.flatMap((element, index) =>
    element === null ? [] : [partOf(element, index)],
  );
}

export function partsCover(cover: Cover, key: PartKey, hides: Hides): Cover {
  if (cover.kind !== 'types') return cover;
  return coverOfTypes(
    cover.types.flatMap((type) => partTypesOf(type, key)),
    hides,
  );
}
