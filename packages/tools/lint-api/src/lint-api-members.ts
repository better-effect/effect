import ts from 'typescript';
import type { PublicApi } from './lint-api-model.ts';
import { isHidden } from './lint-api-symbols.ts';
import type { EntryExport } from './lint-api-symbols.ts';
import { DEPENDENCY_SEGMENT } from './lint-api/bytes-walk.ts';

export interface PublicMember {
  readonly member: string;
  readonly symbol: ts.Symbol;
  readonly declaration: ts.Declaration;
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

function instanceProperties(checker: ts.TypeChecker, target: ts.Symbol): readonly ts.Symbol[] {
  if ((target.flags & INSTANCE_SHAPE) === 0) return [];
  return checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(target));
}

function valueProperties(checker: ts.TypeChecker, target: ts.Symbol): readonly ts.Symbol[] {
  if ((target.flags & ts.SymbolFlags.Value) === 0) return [];
  const properties = checker.getPropertiesOfType(checker.getTypeOfSymbol(target));
  if ((target.flags & ts.SymbolFlags.Class) === 0) return properties;
  return properties.filter((property) => (property.declarations ?? []).some(isStatic));
}

function asMember(program: ts.Program, symbol: ts.Symbol): readonly PublicMember[] {
  const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
  if (declaration === undefined) return [];
  if (!isOwnDeclaration(program, declaration) || !isPublicDeclaration(declaration)) return [];
  return [{ member: symbol.getName(), symbol, declaration }];
}

export function publicMembers(api: PublicApi, exported: EntryExport): readonly PublicMember[] {
  const checker = api.program.getTypeChecker();
  const properties = [
    ...instanceProperties(checker, exported.target),
    ...valueProperties(checker, exported.target),
  ];
  return properties.flatMap((symbol) => asMember(api.program, symbol));
}
