import { settleSync } from '@better-effect/kernel';
import { SymbolFlags } from 'typescript';
import type {
  Node as TsNode,
  SignatureDeclaration,
  Symbol as TsSymbol,
  Type,
  TypeChecker,
  UnionType,
} from 'typescript';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isTypeParameterType, typeArgumentsOf } from '../../kit/type-flags.ts';
import type { TypedServices } from '../../kit/typed.ts';
import { isSignatureDeclaration } from './annotation.ts';

export const MAX_FIXED_TYPE_LENGTH = 80;

const TYPESCRIPT_FILE = Object.freeze(/\.(?:tsx?|[cm]ts)$/);

const PRIMITIVE_NAMES: ReadonlySet<string> = new Set([
  'string',
  'number',
  'boolean',
  'bigint',
  'symbol',
  'void',
  'never',
  'unknown',
  'null',
  'undefined',
  'true',
  'false',
]);

interface Place {
  readonly checker: TypeChecker;
  readonly declaration: SignatureDeclaration;
}

function meantSymbol(checker: TypeChecker, found: TsSymbol): TsSymbol {
  const followed =
    (found.getFlags() & SymbolFlags.Alias) === 0 ? found : checker.getAliasedSymbol(found);
  return checker.getExportSymbolOfSymbol(followed);
}

function namesSymbolAt(checker: TypeChecker, symbol: TsSymbol, location: TsNode): boolean {
  const matches = [SymbolFlags.Alias, SymbolFlags.Type].flatMap((meaning) =>
    checker
      .getSymbolsInScope(location, meaning)
      .filter((found) => found.getName() === symbol.getName()),
  );
  return (
    matches.length > 0 &&
    matches.every(
      (found) => meantSymbol(checker, found) === checker.getExportSymbolOfSymbol(symbol),
    )
  );
}

function isNamed(at: Place, symbol: TsSymbol, parts: readonly Type[]): boolean {
  const { checker, declaration } = at;
  const isTypeParameter = (symbol.getFlags() & SymbolFlags.TypeParameter) !== 0;
  const locations = isTypeParameter ? [declaration] : [declaration, declaration.parent];
  return (
    locations.every((location) => namesSymbolAt(checker, symbol, location)) &&
    parts.every((part) => isNameablePart(at, part))
  );
}

function writtenArguments(checker: TypeChecker, type: Type): readonly Type[] {
  const parameters =
    'target' in type && isRecord(type.target) ? type.target['typeParameters'] : undefined;
  const count = Array.isArray(parameters) ? parameters.length : 0;
  return typeArgumentsOf(checker, type).slice(0, count);
}

function isTypeObject(value: unknown): value is Type {
  return isRecord(value) && typeof value['isUnion'] === 'function';
}

function printedMembers(type: UnionType): readonly Type[] | undefined {
  const origin = 'origin' in type ? type.origin : undefined;
  if (origin === undefined) return type.types;
  return isTypeObject(origin) && origin.isUnion() ? origin.types : undefined;
}

function isNameableUnion(at: Place, type: UnionType): boolean {
  return printedMembers(type)?.every((part) => isNameablePart(at, part)) ?? false;
}

function isPrintedByName(type: Type, symbol: TsSymbol): boolean {
  const target = 'target' in type ? type.target : undefined;
  return (
    isTypeParameterType(type) ||
    type.isClassOrInterface() ||
    (isTypeObject(target) && target.isClassOrInterface()) ||
    (symbol.getFlags() & SymbolFlags.Enum) !== 0
  );
}

function isNameable(at: Place, type: Type): boolean {
  const { checker } = at;
  if (checker.typeToString(type).startsWith('typeof ')) return false;
  if (type.aliasSymbol !== undefined) {
    return isNamed(at, type.aliasSymbol, type.aliasTypeArguments ?? []);
  }
  const symbol = type.getSymbol();
  if (symbol === undefined && type.isUnion()) {
    return isNameableUnion(at, type);
  }
  if (checker.isTupleType(type)) {
    return writtenArguments(checker, type).every((part) => isNameablePart(at, part));
  }
  if (symbol === undefined) {
    return type.isLiteral() || PRIMITIVE_NAMES.has(checker.typeToString(type));
  }
  return isPrintedByName(type, symbol) && isNamed(at, symbol, writtenArguments(checker, type));
}

function isNameablePart(at: Place, type: Type): boolean {
  return at.checker.typeToString(type) === '{}' || isNameable(at, type);
}

function readFixableType(services: TypedServices, fn: NodeRecord): string | undefined {
  const declaration = services.toTsNode(asNode(fn));
  if (!isSignatureDeclaration(declaration)) return undefined;
  if (!TYPESCRIPT_FILE.test(declaration.getSourceFile().fileName)) return undefined;
  const { checker } = services;
  const signature = checker.getSignatureFromDeclaration(declaration);
  if (signature === undefined || checker.getTypePredicateOfSignature(signature) !== undefined) {
    return undefined;
  }
  const type = checker.getReturnTypeOfSignature(signature);
  const text = checker.typeToString(type);
  if (text.length > MAX_FIXED_TYPE_LENGTH) return undefined;
  return isNameable({ checker, declaration }, type) ? text : undefined;
}

export function fixableReturnType(services: TypedServices, fn: NodeRecord): string | undefined {
  const read = settleSync(() => readFixableType(services, fn));
  return read.kind === 'ok' ? read.value : undefined;
}
