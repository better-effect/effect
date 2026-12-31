import type { ESTree } from '@oxlint/plugins';
import { typeProtection } from './readonly-type.ts';
import type { Hides } from './readonly-type.ts';

type TypeNode = ESTree.TSTypeAnnotation['typeAnnotation'];

export type Cover = 'none' | 'shallow' | 'typed' | 'asserted';

const CONST_ASSERTION = 'const';

function typeCover(type: TypeNode, hides: Hides): Cover {
  const protection = typeProtection(type, hides);
  if (protection === 'deep') return 'typed';
  return protection === 'shallow' ? 'shallow' : 'none';
}

function isConstAssertion(type: TypeNode): boolean {
  return (
    type.type === 'TSTypeReference' &&
    type.typeName.type === 'Identifier' &&
    type.typeName.name === CONST_ASSERTION
  );
}

export function declaredCover(
  annotation: ESTree.TSTypeAnnotation | null | undefined,
  hides: Hides,
): Cover | undefined {
  const type = annotation?.typeAnnotation;
  return type === undefined ? undefined : typeCover(type, hides);
}

export function holdsValue(cover: Cover): boolean {
  return cover !== 'none';
}

export function partsCover(cover: Cover): Cover {
  return cover === 'shallow' ? 'none' : cover;
}

export function operandCover(cover: Cover): Cover {
  return cover === 'asserted' ? 'none' : cover;
}

export function coverOf(value: ESTree.Node, inherited: Cover, hides: Hides): Cover {
  if (value.type === 'ParenthesizedExpression') {
    return coverOf(value.expression, inherited, hides);
  }
  if (value.type === 'TSSatisfiesExpression') {
    return coverOf(value.expression, operandCover(inherited), hides);
  }
  if (value.type !== 'TSAsExpression' && value.type !== 'TSTypeAssertion') return inherited;
  const type = value.typeAnnotation;
  return isConstAssertion(type) ? 'asserted' : typeCover(type, hides);
}
