// The names `lint:api/casing` judges: the export names of every entry and the member names of what they
// export, one level deep, each once per written declaration, with the forms each name may take.
import ts from 'typescript';
import { isHidden, relativeFile } from './lint-api-symbols.ts';
import type { PublicApi } from './lint-api.ts';
import type { Casing } from './lint-api-casing-spelling.ts';

/** One public name: an export of an entry, or a member of an exported type or value. */
export interface PublicName {
  readonly name: string;
  /** The part of the name that is cased: the export name, or the member without its owner. */
  readonly written: string;
  /** The forms that part may take. */
  readonly casing: Casing;
  /** Path of the declaring file, relative to the root, with `/` separators. */
  readonly file: string;
  /** 1-based line of the declared name. */
  readonly line: number;
}

/** A name that is cased; any other key is data, such as a rule id or a sentence. */
const IDENTIFIER = /^[$A-Z_a-z][$\w]*$/;

const SOURCE_PREFIX = 'packages/';
const DEPENDENCY_SEGMENT = '/node_modules/';
const DEFAULT_EXPORT = 'default';
const CONST_ASSERTION = 'const';
const TYPE_FLAGS = ts.SymbolFlags.Class | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias;
const MEMBERED_VALUE_FLAGS =
  ts.SymbolFlags.Class | ts.SymbolFlags.Variable | ts.SymbolFlags.Function;
const LITERAL_FLAGS = ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral;

interface Reader {
  readonly root: string;
  readonly checker: ts.TypeChecker;
}

/** One name and the key that makes it one: a written declaration under a public name. */
interface Listed {
  readonly key: string;
  readonly found: PublicName;
}

type NamedOwner = ts.Node & { readonly name: ts.Identifier };

function isOurs(root: string, declaration: ts.Declaration): boolean {
  const file = relativeFile(root, declaration.getSourceFile().fileName);
  return file.startsWith(SOURCE_PREFIX) && !file.includes(DEPENDENCY_SEGMENT);
}

/** The name at the place of `declaration`, made one by the position of `identity`. */
function listedAt(
  reader: Reader,
  declaration: ts.Declaration,
  identity: ts.Declaration,
  named: Pick<PublicName, 'name' | 'written' | 'casing'>,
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

function isConstant(declaration: ts.Declaration | undefined): boolean {
  if (declaration === undefined || !ts.isVariableDeclaration(declaration)) return false;
  return (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0;
}

function exportCasing(checker: ts.TypeChecker, target: ts.Symbol): Casing {
  if ((target.flags & TYPE_FLAGS) !== 0) {
    return { style: 'pascal', constant: false, constructible: false };
  }
  if ((target.flags & ts.SymbolFlags.Value) === 0) {
    return { style: 'camel', constant: false, constructible: false };
  }
  const type = typeOf(checker, target);
  return {
    style: 'camel',
    constant: isConstant(target.valueDeclaration) && type.getCallSignatures().length === 0,
    constructible: type.getConstructSignatures().length > 0,
  };
}

/** True for an import or export specifier that hands a name on unchanged. */
function passesOn(declaration: ts.Declaration): boolean {
  if (!ts.isImportSpecifier(declaration) && !ts.isExportSpecifier(declaration)) return false;
  const { propertyName, name } = declaration;
  return propertyName === undefined || propertyName.text === name.text;
}

/** The written alias that gives a renamed export its public name. */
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

/** The export name itself: at our declaration of the target, else at the statement that renames it. */
function exportName(reader: Reader, exported: ts.Symbol, target: ts.Symbol): readonly Listed[] {
  if (exported.name === DEFAULT_EXPORT) return [];
  const own = target.declarations?.find((node) => isOurs(reader.root, node));
  const renamed = exported.name !== target.name;
  const declaration = own ?? (renamed ? exported.declarations?.[0] : undefined);
  if (declaration === undefined) return [];
  const alias = renamed ? introducingAlias(reader.checker, exported) : undefined;
  const { name } = exported;
  const casing = exportCasing(reader.checker, target);
  return [listedAt(reader, declaration, alias ?? declaration, { name, written: name, casing })];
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

/** True for data of a value: a `static` class property, or a member written inside a variable. */
function isValueData(declaration: ts.Declaration): boolean {
  const isStatic = (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Static) !== 0;
  if (isStatic && ts.isPropertyDeclaration(declaration)) return true;
  const holder = ts.findAncestor(
    declaration.parent,
    (node) =>
      ts.isVariableDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isClassLike(node) ||
      ts.isFunctionLike(node),
  );
  return holder !== undefined && ts.isVariableDeclaration(holder);
}

/** True for a property of an object literal asserted `as const`, which makes it readonly. */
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

/** True for a declaration whose member name is ours to case. */
function isJudged(root: string, declaration: ts.Declaration): boolean {
  if (!isOurs(root, declaration) || isHidden(declaration)) return false;
  const name = ts.getNameOfDeclaration(declaration);
  return name === undefined || !(ts.isPrivateIdentifier(name) || ts.isComputedPropertyName(name));
}

/** One name for every written declaration of a property. */
function memberNames(reader: Reader, member: ts.Symbol): readonly Listed[] {
  const written = member.name;
  if (!IDENTIFIER.test(written)) return [];
  const declarations = (member.declarations ?? []).filter((node) => isJudged(reader.root, node));
  return declarations.map((declaration) => {
    const owner = ts.findAncestor(declaration.parent, isNamedOwner);
    const name = owner === undefined ? written : `${owner.name.text}.${written}`;
    const casing = memberCasing(declaration, typeOf(reader.checker, member));
    return listedAt(reader, declaration, declaration, { name, written, casing });
  });
}

/** The types whose properties are the members of an export; a union gives each of its parts. */
function memberTypes(checker: ts.TypeChecker, target: ts.Symbol): readonly ts.Type[] {
  const declared =
    (target.flags & TYPE_FLAGS) === 0 ? [] : [checker.getDeclaredTypeOfSymbol(target)];
  const value = (target.flags & MEMBERED_VALUE_FLAGS) === 0 ? [] : [typeOf(checker, target)];
  return [...declared, ...value].flatMap((type) => (type.isUnion() ? type.types : [type]));
}

function namesOfExport(reader: Reader, exported: ts.Symbol): readonly Listed[] {
  const { checker } = reader;
  const target =
    (exported.flags & ts.SymbolFlags.Alias) === 0 ? exported : checker.getAliasedSymbol(exported);
  const members = memberTypes(checker, target)
    .flatMap((type) => checker.getPropertiesOfType(type))
    .flatMap((member) => memberNames(reader, member));
  return [...exportName(reader, exported, target), ...members];
}

function namesOfEntry(reader: Reader, source: ts.SourceFile | undefined): readonly Listed[] {
  const moduleSymbol =
    source === undefined ? undefined : reader.checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) return [];
  return reader.checker
    .getExportsOfModule(moduleSymbol)
    .flatMap((exported) => namesOfExport(reader, exported));
}

/** The public names of every entry, each once per written declaration. */
export function publicNames(api: PublicApi): readonly PublicName[] {
  const reader: Reader = { root: api.root, checker: api.program.getTypeChecker() };
  const once = new Map<string, PublicName>();
  const listed = api.entries.flatMap((entry) =>
    namesOfEntry(reader, api.program.getSourceFile(entry.file)),
  );
  for (const { key, found } of listed) {
    if (!once.has(key)) once.set(key, found);
  }
  return [...once.values()];
}
