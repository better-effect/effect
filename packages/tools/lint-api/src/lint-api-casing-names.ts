import ts from 'typescript';
import {
  ancestorOf,
  isConstant,
  isHidden,
  pathInPackages,
  relativeFile,
} from './lint-api-symbols.ts';
import type { ApiEntry, ApiFinding, ApiRepository, PublicApi } from './lint-api-types.ts';
import type { Casing } from './lint-api-casing-spelling.ts';

type Binding = Pick<ApiFinding, 'packageName' | 'subpath' | 'exportName'>;

export interface PublicName extends Binding {
  readonly name: string;
  readonly written: string;
  readonly casing: Casing;
  readonly file: string;
  readonly line: number;
}

const IDENTIFIER = Object.freeze(/^[$A-Z_a-z][$\w]*$/);

const DEPENDENCY_SEGMENT = '/node_modules/';
const DEFAULT_EXPORT = 'default';
const CONST_ASSERTION = 'const';
const TYPE_FLAGS = ts.SymbolFlags.Class | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias;
const MEMBERED_VALUE_FLAGS =
  ts.SymbolFlags.Class | ts.SymbolFlags.Variable | ts.SymbolFlags.Function;
const LITERAL_FLAGS = ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral;
const DEFAULTS_NAME = Object.freeze(/^DEFAULT_[A-Z0-9]+(?:_[A-Z0-9]+)*$/u);

interface Reader extends ApiRepository {
  readonly checker: ts.TypeChecker;
}

interface Listed {
  readonly key: string;
  readonly found: PublicName;
}

type NamedOwner = ts.Node & { readonly name: ts.Identifier };

type Holder =
  | ts.VariableDeclaration
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.ClassLikeDeclaration
  | ts.SignatureDeclaration;

function isOurs(repository: ApiRepository, declaration: ts.Declaration): boolean {
  const inside = pathInPackages(repository, declaration.getSourceFile().fileName);
  return inside !== undefined && !`/${inside}`.includes(DEPENDENCY_SEGMENT);
}

function listedAt(
  reader: Reader,
  declaration: ts.Declaration,
  identity: ts.Declaration,
  named: Omit<PublicName, 'file' | 'line'>,
): Listed {
  const source = declaration.getSourceFile();
  const start = (ts.getNameOfDeclaration(declaration) ?? declaration).getStart(source);
  const owner = identity.getSourceFile();
  return {
    key: `${owner.fileName}:${String(identity.getStart(owner))}:${named.name}`,
    found: {
      ...named,
      file: relativeFile(reader.root, source.fileName),
      line: source.getLineAndCharacterOfPosition(start).line + 1,
    },
  };
}

function typeOf(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Type {
  return checker.getNonNullableType(checker.getTypeOfSymbol(symbol));
}

function isConstantValue(declaration: ts.Declaration | undefined): boolean {
  if (declaration === undefined) return false;
  if (!ts.isVariableDeclaration(declaration) && !ts.isBindingElement(declaration)) return false;
  return isConstant(declaration);
}

function exportCasing(checker: ts.TypeChecker, target: ts.Symbol, name: string): Casing {
  if ((target.flags & TYPE_FLAGS) !== 0) {
    return { style: 'pascal', constant: false, constructible: false };
  }
  if ((target.flags & ts.SymbolFlags.Value) === 0) {
    return { style: 'camel', constant: false, constructible: false };
  }
  const type = typeOf(checker, target);
  const isFunctionValue = type.getCallSignatures().length > 0;
  return {
    style: 'camel',
    constant:
      isConstantValue(target.valueDeclaration) && (!isFunctionValue || DEFAULTS_NAME.test(name)),
    constructible: type.getConstructSignatures().length > 0,
  };
}

function passesOn(declaration: ts.Declaration): boolean {
  if (!ts.isImportSpecifier(declaration) && !ts.isExportSpecifier(declaration)) return false;
  const { propertyName, name } = declaration;
  return propertyName === undefined || propertyName.text === name.text;
}

function introducingAlias(
  checker: ts.TypeChecker,
  exported: ts.Symbol,
): ts.Declaration | undefined {
  const seen = new Set<ts.Symbol>();
  let step: ts.Symbol | undefined = exported;
  while (step !== undefined && (step.flags & ts.SymbolFlags.Alias) !== 0 && !seen.has(step)) {
    seen.add(step);
    const declaration: ts.Declaration | undefined = step.declarations?.[0];
    if (declaration !== undefined && !passesOn(declaration)) return declaration;
    step = checker.getImmediateAliasedSymbol(step);
  }
  return undefined;
}

function exportName(
  reader: Reader,
  exported: ts.Symbol,
  target: ts.Symbol,
  binding: Binding,
): readonly Listed[] {
  if (exported.name === DEFAULT_EXPORT) return [];
  const own = target.declarations?.find((node) => isOurs(reader, node));
  const renamed = exported.name !== target.name;
  const declaration = own ?? (renamed ? exported.declarations?.[0] : undefined);
  if (declaration === undefined) return [];
  const alias = renamed ? introducingAlias(reader.checker, exported) : undefined;
  const { name } = exported;
  const casing = exportCasing(reader.checker, target, name);
  const named = { ...binding, name, written: name, casing };
  return [listedAt(reader, declaration, alias ?? declaration, named)];
}

function isNamedOwner(node: ts.Node): node is NamedOwner {
  const owns =
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isVariableDeclaration(node) ||
    ts.isFunctionDeclaration(node);
  return owns && node.name !== undefined && ts.isIdentifier(node.name);
}

function isHolder(node: ts.Node): node is Holder {
  return (
    ts.isVariableDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isClassLike(node) ||
    ts.isFunctionLike(node)
  );
}

function isValueData(declaration: ts.Declaration): boolean {
  const isStatic = (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Static) !== 0;
  if (isStatic && ts.isPropertyDeclaration(declaration)) return true;
  const holder = ancestorOf(declaration.parent, isHolder);
  return holder !== undefined && ts.isVariableDeclaration(holder);
}

function isConstAsserted(declaration: ts.Declaration): boolean {
  const literal = declaration.parent;
  if (!ts.isObjectLiteralExpression(literal) || !ts.isAsExpression(literal.parent)) return false;
  const { type } = literal.parent;
  if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return false;
  return type.typeName.text === CONST_ASSERTION;
}

function isReadonly(declaration: ts.Declaration): boolean {
  const flags = ts.getCombinedModifierFlags(declaration);
  return (flags & ts.ModifierFlags.Readonly) !== 0 || isConstAsserted(declaration);
}

function memberCasing(declaration: ts.Declaration, type: ts.Type): Casing {
  const fixed = isReadonly(declaration) || (type.flags & LITERAL_FLAGS) !== 0;
  return {
    style: 'camel',
    constant: fixed && type.getCallSignatures().length === 0 && isValueData(declaration),
    constructible: type.getConstructSignatures().length > 0,
  };
}

function isJudged(repository: ApiRepository, declaration: ts.Declaration): boolean {
  if (!isOurs(repository, declaration) || isHidden(declaration)) return false;
  const name = ts.getNameOfDeclaration(declaration);
  return name === undefined || !(ts.isPrivateIdentifier(name) || ts.isComputedPropertyName(name));
}

function memberNames(reader: Reader, member: ts.Symbol, binding: Binding): readonly Listed[] {
  const written = member.name;
  if (!IDENTIFIER.test(written)) return [];
  const declarations = (member.declarations ?? []).filter((node) => isJudged(reader, node));
  return declarations.map((declaration) => {
    const owner = ancestorOf(declaration.parent, isNamedOwner);
    const name = owner === undefined ? written : `${owner.name.text}.${written}`;
    const casing = memberCasing(declaration, typeOf(reader.checker, member));
    return listedAt(reader, declaration, declaration, { ...binding, name, written, casing });
  });
}

function memberTypes(checker: ts.TypeChecker, target: ts.Symbol): readonly ts.Type[] {
  const declared =
    (target.flags & TYPE_FLAGS) === 0 ? [] : [checker.getDeclaredTypeOfSymbol(target)];
  const value = (target.flags & MEMBERED_VALUE_FLAGS) === 0 ? [] : [typeOf(checker, target)];
  return [...declared, ...value].flatMap((type) => (type.isUnion() ? type.types : [type]));
}

function namesOfExport(reader: Reader, entry: ApiEntry, exported: ts.Symbol): readonly Listed[] {
  const { checker } = reader;
  const { packageName, subpath } = entry;
  const binding = { packageName, subpath, exportName: exported.name };
  const target =
    (exported.flags & ts.SymbolFlags.Alias) === 0 ? exported : checker.getAliasedSymbol(exported);
  const members = memberTypes(checker, target)
    .flatMap((type) => checker.getPropertiesOfType(type))
    .flatMap((member) => memberNames(reader, member, binding));
  return [...exportName(reader, exported, target, binding), ...members];
}

function namesOfEntry(
  reader: Reader,
  entry: ApiEntry,
  source: ts.SourceFile | undefined,
): readonly Listed[] {
  const moduleSymbol =
    source === undefined ? undefined : reader.checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) return [];
  return reader.checker
    .getExportsOfModule(moduleSymbol)
    .flatMap((exported) => namesOfExport(reader, entry, exported));
}

export function publicNames(
  api: PublicApi,
  isPreferred: (found: PublicName) => boolean = () => true,
): readonly PublicName[] {
  const reader: Reader = {
    root: api.root,
    packages: api.packages,
    checker: api.program.getTypeChecker(),
  };
  const once = new Map<string, PublicName>();
  const listed = api.entries.flatMap((entry) =>
    namesOfEntry(reader, entry, api.program.getSourceFile(entry.file)),
  );
  for (const { key, found } of listed) {
    const kept = once.get(key);
    if (kept === undefined || (!isPreferred(kept) && isPreferred(found))) once.set(key, found);
  }
  return [...once.values()];
}
