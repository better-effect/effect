import ts from 'typescript';
import { isReference, noteAliases, originOf, referenceArguments } from './bytes-walk.ts';
import type { Direction, Walk } from './bytes-walk.ts';

export interface Carried {
  readonly type: ts.Type;
  readonly given: ReadonlyMap<ts.Type, Carried>;
}

export interface LibraryBase {
  readonly owner: ts.Type;
  readonly declaration: ts.Declaration;
  readonly base: Carried;
}

interface WrittenBase {
  readonly declaration: ts.Declaration;
  readonly type: ts.Type;
}

export function resolved(carried: Carried): Carried {
  const next = carried.given.get(carried.type);
  return next === undefined ? carried : resolved(next);
}

function declaredForm(type: ts.Type): ts.InterfaceType | undefined {
  const target: ts.Type = isReference(type) ? type.target : type;
  return target.isClassOrInterface() ? target : undefined;
}

function givenTypes(
  walk: Walk,
  form: ts.InterfaceType,
  { type, given }: Carried,
): ReadonlyMap<ts.Type, Carried> {
  const values = referenceArguments(walk, type);
  const pairs = (form.typeParameters ?? []).flatMap((parameter, index) => {
    const value = values[index];
    return value === undefined ? [] : [[parameter, { type: value, given }] as const];
  });
  return new Map<ts.Type, Carried>(pairs);
}

function extendsTypes(declaration: ts.Declaration): readonly ts.ExpressionWithTypeArguments[] {
  if (!ts.isInterfaceDeclaration(declaration) && !ts.isClassLike(declaration)) return [];
  const clauses: readonly ts.HeritageClause[] = declaration.heritageClauses ?? [];
  return clauses
    .filter(({ token }) => token === ts.SyntaxKind.ExtendsKeyword)
    .flatMap(({ types }) => types);
}

function writtenBases(
  walk: Walk,
  form: ts.InterfaceType,
  direction: Direction,
): readonly WrittenBase[] {
  const [classBase] = walk.checker.getBaseTypes(form);
  return (form.getSymbol()?.declarations ?? []).flatMap((declaration) =>
    extendsTypes(declaration).flatMap((written) => {
      if (direction === 'in') noteAliases(walk, written);
      const type = ts.isClassLike(declaration)
        ? classBase
        : walk.checker.getTypeFromTypeNode(written);
      return type === undefined ? [] : [{ declaration, type }];
    }),
  );
}

function noteInputBase(walk: Walk, base: ts.Type, direction: Direction): void {
  const symbol = base.getSymbol();
  if (direction === 'in' && symbol !== undefined) walk.reached.add(symbol);
}

export function libraryBases(
  walk: Walk,
  carried: Carried,
  direction: Direction,
): readonly LibraryBase[] {
  const owner = declaredForm(carried.type);
  if (owner === undefined) return [];
  const given = givenTypes(walk, owner, carried);
  return writtenBases(walk, owner, direction).flatMap(({ declaration, type }) =>
    (type.isIntersection() ? type.types : [type]).flatMap((part): readonly LibraryBase[] => {
      if (declaredForm(part) === undefined) return [];
      const base: Carried = { type: part, given };
      if (originOf(walk, part.getSymbol()) !== 'own') return [{ owner, declaration, base }];
      noteInputBase(walk, part, direction);
      return libraryBases(walk, base, direction);
    }),
  );
}
