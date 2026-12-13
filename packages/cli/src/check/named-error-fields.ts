import {
  ObjectFlags,
  SymbolFlags,
  TypeFlags,
  TypeFormatFlags,
  SignatureKind,
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isStringLiteral,
} from 'typescript';
import type {
  NewExpression,
  ObjectLiteralElementLike,
  ObjectType,
  SourceFile,
  Symbol as TsSymbol,
  Type,
  TypeChecker,
  TypeReference,
} from 'typescript';

export const UNNAMEABLE_FIELD_TYPE = 'unknown';

const FORBIDDEN_FIELD = 'name';

const IMPORT_TYPE_TEXT = 'import(';

const FIELD_SEPARATOR = '; ';

const PRIMITIVE_FLAGS =
  TypeFlags.String |
  TypeFlags.Number |
  TypeFlags.Boolean |
  TypeFlags.BigInt |
  TypeFlags.Null |
  TypeFlags.Undefined |
  TypeFlags.Void |
  TypeFlags.ESSymbol;

const IN_PLACE_OBJECT = SymbolFlags.TypeLiteral | SymbolFlags.ObjectLiteral;

const VALUE_HOLDER = SymbolFlags.Class | SymbolFlags.Enum;

export interface FieldScope {
  readonly checker: TypeChecker;
  readonly sourceFile: SourceFile;
}

function isObjectType(type: Type): type is ObjectType {
  return (type.flags & TypeFlags.Object) !== 0;
}

function isReference(type: Type): type is TypeReference {
  return isObjectType(type) && (type.objectFlags & ObjectFlags.Reference) !== 0;
}

function isTuple(type: TypeReference): boolean {
  return (type.target.objectFlags & ObjectFlags.Tuple) !== 0;
}

function keyOf(name: ObjectLiteralElementLike['name'], sourceFile: SourceFile): string | undefined {
  if (name !== undefined && isIdentifier(name)) return name.text;
  if (name !== undefined && isStringLiteral(name)) return name.getText(sourceFile);
  return undefined;
}

function keyValue(name: ObjectLiteralElementLike['name']): string | undefined {
  if (name !== undefined && (isIdentifier(name) || isStringLiteral(name))) return name.text;
  return undefined;
}

function symbolMeansItself(scope: FieldScope, symbol: TsSymbol, meaning: SymbolFlags): boolean {
  const found = scope.checker.resolveName(symbol.name, scope.sourceFile, meaning, false);
  if (found === undefined) return false;
  const target =
    (found.flags & SymbolFlags.Alias) === 0 ? found : scope.checker.getAliasedSymbol(found);
  return target === symbol;
}

function isConstructorType(scope: FieldScope, type: Type, symbol: TsSymbol): boolean {
  if ((symbol.flags & VALUE_HOLDER) === 0) return false;
  if (scope.checker.getTypeOfSymbol(symbol) !== type) return false;
  return symbolMeansItself(scope, symbol, SymbolFlags.Value);
}

function hasOnlyProperties(scope: FieldScope, type: Type): boolean {
  const { checker } = scope;
  return (
    checker.getSignaturesOfType(type, SignatureKind.Call).length === 0 &&
    checker.getSignaturesOfType(type, SignatureKind.Construct).length === 0 &&
    checker.getIndexInfosOfType(type).length === 0
  );
}

function inPlaceObjectPasses(scope: FieldScope, type: Type, path: ReadonlySet<Type>): boolean {
  if (!hasOnlyProperties(scope, type)) return false;
  return scope.checker
    .getPropertiesOfType(type)
    .every((property) => isNameable(scope, scope.checker.getTypeOfSymbol(property), path));
}

function namedObjectPasses(
  scope: FieldScope,
  type: Type,
  symbol: TsSymbol,
  path: ReadonlySet<Type>,
): boolean {
  if (isConstructorType(scope, type, symbol)) return true;
  if (!isObjectType(type)) return false;
  if ((symbol.flags & IN_PLACE_OBJECT) !== 0) return inPlaceObjectPasses(scope, type, path);
  if (!symbolMeansItself(scope, symbol, SymbolFlags.Type)) return false;
  if (!isReference(type)) return true;
  if (isTuple(type)) return false;
  return scope.checker
    .getTypeArguments(type)
    .every((argument) => isNameable(scope, argument, path));
}

function aliasPasses(scope: FieldScope, type: Type, path: ReadonlySet<Type>): boolean {
  const alias = type.aliasSymbol;
  if (alias === undefined) return false;
  if (!symbolMeansItself(scope, alias, SymbolFlags.Type)) return false;
  return (type.aliasTypeArguments ?? []).every((argument) => isNameable(scope, argument, path));
}

function isNameable(scope: FieldScope, type: Type, path: ReadonlySet<Type>): boolean {
  if ((type.flags & PRIMITIVE_FLAGS) !== 0) return true;
  if (path.has(type)) return false;
  const next = new Set([...path, type]);
  if (type.aliasSymbol !== undefined) return aliasPasses(scope, type, next);
  if ((type.flags & TypeFlags.EnumLike) !== 0) {
    const symbol = type.getSymbol();
    return symbol !== undefined && symbolMeansItself(scope, symbol, SymbolFlags.Type);
  }
  if (type.isUnionOrIntersection())
    return type.types.every((member) => isNameable(scope, member, next));
  const symbol = type.getSymbol();
  return symbol !== undefined && namedObjectPasses(scope, type, symbol, next);
}

function printedType(scope: FieldScope, type: Type): string {
  const widened = scope.checker.getBaseTypeOfLiteralType(type);
  if (!isNameable(scope, widened, new Set())) return UNNAMEABLE_FIELD_TYPE;
  const text = scope.checker.typeToString(widened, scope.sourceFile, TypeFormatFlags.NoTruncation);
  return text.includes(IMPORT_TYPE_TEXT) ? UNNAMEABLE_FIELD_TYPE : text;
}

function fieldOf(scope: FieldScope, property: ObjectLiteralElementLike): string | undefined {
  if (!isPropertyAssignment(property) && !isShorthandPropertyAssignment(property)) return undefined;
  const key = keyOf(property.name, scope.sourceFile);
  if (key === undefined || keyValue(property.name) === FORBIDDEN_FIELD) return undefined;
  const type = scope.checker.getTypeAtLocation(property.name);
  return `${key}: ${printedType(scope, type)}`;
}

function hasDuplicateKey(properties: readonly ObjectLiteralElementLike[]): boolean {
  const keys = properties.map((property) => keyValue(property.name));
  return new Set(keys).size !== keys.length;
}

export function fieldsOf(
  scope: FieldScope,
  creation: NewExpression,
): readonly string[] | undefined {
  const argumentsOf = creation.arguments ?? [];
  if (argumentsOf.length === 0) return [];
  const [only] = argumentsOf;
  if (argumentsOf.length !== 1 || only === undefined || !isObjectLiteralExpression(only)) {
    return undefined;
  }
  if (hasDuplicateKey(only.properties)) return undefined;
  const fields = only.properties.map((property) => fieldOf(scope, property));
  return fields.every((field) => field !== undefined) ? fields : undefined;
}

export function joinFields(fields: readonly string[]): string {
  return fields.join(FIELD_SEPARATOR);
}
