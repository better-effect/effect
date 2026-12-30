import ts from 'typescript';
import type { PublicApi } from './lint-api-types.ts';
import { isHidden } from './lint-api-symbols.ts';
import type { EntryExport } from './lint-api-symbols.ts';
import { DEPENDENCY_SEGMENT } from './lint-api/bytes-walk.ts';

export interface PublicMember {
  readonly member: string;
  readonly symbol: ts.Symbol;
  readonly declaration: ts.Declaration;
  readonly holder: ts.Type;
}

interface Holder {
  readonly type: ts.Type;
  readonly properties: readonly ts.Symbol[];
}

const INSTANCE_SHAPE = ts.SymbolFlags.Class | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias;

export function isOwnDeclaration(program: ts.Program, declaration: ts.Declaration): boolean {
  const source = declaration.getSourceFile();
  return (
    !program.isSourceFileDefaultLibrary(source) && !source.fileName.includes(DEPENDENCY_SEGMENT)
  );
}

export function isPublicDeclaration(declaration: ts.Declaration): boolean {
  if (isHidden(declaration)) return false;
  const name = ts.getNameOfDeclaration(declaration);
  return name === undefined || !ts.isPrivateIdentifier(name);
}

function isStatic(declaration: ts.Declaration): boolean {
  return (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Static) !== 0;
}

function instanceHolders(checker: ts.TypeChecker, target: ts.Symbol): readonly Holder[] {
  if ((target.flags & INSTANCE_SHAPE) === 0) return [];
  const type = checker.getDeclaredTypeOfSymbol(target);
  return [{ type, properties: checker.getPropertiesOfType(type) }];
}

function valueHolders({ target, value }: EntryExport, checker: ts.TypeChecker): readonly Holder[] {
  if (!value || (target.flags & ts.SymbolFlags.Value) === 0) return [];
  const type = checker.getNonNullableType(checker.getTypeOfSymbol(target));
  const properties = checker.getPropertiesOfType(type);
  if ((target.flags & ts.SymbolFlags.Class) === 0) return [{ type, properties }];
  const own = properties.filter(
    (property) =>
      target.exports?.has(property.escapedName) === true ||
      (property.declarations ?? []).some(isStatic),
  );
  return [{ type, properties: own }];
}

function asMember(
  program: ts.Program,
  symbol: ts.Symbol,
  holder: ts.Type,
): readonly PublicMember[] {
  const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
  if (declaration === undefined) return [];
  if (!isOwnDeclaration(program, declaration) || !isPublicDeclaration(declaration)) return [];
  return [{ member: symbol.getName(), symbol, declaration, holder }];
}

export function publicMembers(api: PublicApi, exported: EntryExport): readonly PublicMember[] {
  const checker = api.program.getTypeChecker();
  const holders = [
    ...instanceHolders(checker, exported.target),
    ...valueHolders(exported, checker),
  ];
  return holders.flatMap(({ type, properties }) =>
    properties.flatMap((symbol) => asMember(api.program, symbol, type)),
  );
}
