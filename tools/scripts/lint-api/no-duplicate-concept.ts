import ts from 'typescript';
import { isObjectType, unaliasedSymbol } from '@better-effect/tools-io/typescript-source';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from '../lint-api-types.ts';
import { publicEntryExports, relativeFile } from '../lint-api-symbols.ts';
import type { PublicEntryExport } from '../lint-api-symbols.ts';

export const NO_DUPLICATE_CONCEPT_RULE = 'no-duplicate-concept';

export const MIN_SHAPE_MEMBERS = 2;

const DEFAULT_EXPORT = 'default';
const STUB_NAME = 'notImplemented';

const PACKAGE_FOLDER = /^packages\/([^/]+)\//;

export interface PublicExport {
  readonly entry: ApiEntry;
  readonly packageDir: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly symbol: ts.Symbol;
  readonly inDeclaringPackage: boolean;
}

interface Group {
  readonly symbol: ts.Symbol;
  readonly first: PublicExport;
  readonly items: readonly PublicExport[];
}

interface Draft {
  readonly item: PublicExport;
  readonly message: string;
}

const labelOf = ({ packageDir, name }: PublicExport): string => `${packageDir}:${name}`;

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  return left > right ? 1 : 0;
}

function folderOf(root: string, file: string): string | undefined {
  return PACKAGE_FOLDER.exec(relativeFile(root, file))?.[1];
}

function declaringPackage(root: string, symbol: ts.Symbol): string | undefined {
  const declaration = symbol.declarations?.[0];
  return declaration === undefined
    ? undefined
    : folderOf(root, declaration.getSourceFile().fileName);
}

function located(api: PublicApi, { entry, exported }: PublicEntryExport): readonly PublicExport[] {
  const declaration = exported.written.declarations?.[0];
  if (exported.name === DEFAULT_EXPORT || declaration === undefined) return [];
  const source = declaration.getSourceFile();
  const packageDir = folderOf(api.root, entry.file) ?? entry.packageName;
  return [
    {
      entry,
      packageDir,
      name: exported.name,
      file: relativeFile(api.root, source.fileName),
      line: source.getLineAndCharacterOfPosition(declaration.getStart(source)).line + 1,
      symbol: exported.target,
      inDeclaringPackage: declaringPackage(api.root, exported.target) === packageDir,
    },
  ];
}

function exportOrder(first: PublicExport, second: PublicExport): number {
  if (first.inDeclaringPackage !== second.inDeclaringPackage) {
    return first.inDeclaringPackage ? -1 : 1;
  }
  return compareText(labelOf(first), labelOf(second));
}

export function publicExports(api: PublicApi): readonly PublicExport[] {
  return publicEntryExports(api.program, api.entries)
    .flatMap((item) => located(api, item))
    .toSorted(exportOrder);
}

function groupsOf(items: readonly PublicExport[]): readonly Group[] {
  return [...Map.groupBy(items, ({ symbol }) => symbol)].flatMap(([symbol, grouped]) => {
    const [first] = grouped;
    return first === undefined ? [] : [{ symbol, first, items: grouped }];
  });
}

function keptName(group: Group): string {
  const declared = group.symbol.getName();
  return group.items.some(({ name }) => name === declared) ? declared : group.first.name;
}

function firstNamed(group: Group, name: string): PublicExport {
  return group.items.find((item) => item.name === name) ?? group.first;
}

function aliasMessage(kept: PublicExport): string {
  return `second public name for ${labelOf(kept)}; export the concept once, under one name (PC-106 one way per task)`;
}

function shapeMessage(earlier: PublicExport): string {
  return `same members as ${labelOf(earlier)}; reuse that type, or make the two concepts differ (PC-009, PC-106)`;
}

function secondNames(group: Group): readonly Draft[] {
  const kept = keptName(group);
  const others = [...new Set(group.items.map(({ name }) => name))].filter((name) => name !== kept);
  const message = aliasMessage(firstNamed(group, kept));
  return others.map((name) => ({ item: firstNamed(group, name), message }));
}

function referenceOf(declaration: ts.Declaration): ts.Node | undefined {
  if (ts.isVariableDeclaration(declaration)) {
    const { initializer } = declaration;
    const isConstant = (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0;
    return isConstant && initializer !== undefined && ts.isIdentifier(initializer)
      ? initializer
      : undefined;
  }
  if (!ts.isTypeAliasDeclaration(declaration) || declaration.typeParameters !== undefined) {
    return undefined;
  }
  const { type } = declaration;
  return ts.isTypeReferenceNode(type) && type.typeArguments === undefined
    ? type.typeName
    : undefined;
}

function aliasTarget(api: PublicApi, group: Group): ts.Symbol | undefined {
  const declaration = group.symbol.declarations?.[0];
  const reference = declaration === undefined ? undefined : referenceOf(declaration);
  if (reference === undefined) return undefined;
  const checker = api.program.getTypeChecker();
  const found = checker.getSymbolAtLocation(reference);
  return found === undefined ? undefined : unaliasedSymbol(checker, found);
}

function aliasDraft(
  api: PublicApi,
  byName: ReadonlyMap<ts.Symbol, Group>,
  group: Group,
): readonly Draft[] {
  const target = aliasTarget(api, group);
  const isOther = target !== undefined && target !== group.symbol && target.getName() !== STUB_NAME;
  const kept = isOther ? byName.get(target) : undefined;
  return kept === undefined ? [] : [{ item: group.first, message: aliasMessage(kept.first) }];
}

function isPlainDeclaration(declaration: ts.Declaration): boolean {
  return (
    (ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration)) &&
    declaration.typeParameters === undefined
  );
}

function isMemberDeclaration(declaration: ts.Declaration): boolean {
  const isMember =
    ts.isPropertySignature(declaration) ||
    ts.isPropertyDeclaration(declaration) ||
    ts.isMethodSignature(declaration) ||
    ts.isAccessor(declaration);
  return (
    isMember &&
    (ts.isInterfaceDeclaration(declaration.parent) || ts.isTypeLiteralNode(declaration.parent))
  );
}

function isDeclared(property: ts.Symbol): boolean {
  const declarations = property.declarations ?? [];
  return declarations.length > 0 && declarations.every(isMemberDeclaration);
}

function isReadOnly(property: ts.Symbol): boolean {
  const declarations = property.declarations ?? [];
  const hasSetter = declarations.some((declaration) => ts.isSetAccessor(declaration));
  return declarations.every(
    (declaration) =>
      (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Readonly) !== 0 ||
      (ts.isGetAccessor(declaration) && !hasSetter),
  );
}

function declaredShape(api: PublicApi, symbol: ts.Symbol): ts.ObjectType | undefined {
  const type = api.program.getTypeChecker().getDeclaredTypeOfSymbol(symbol);
  const hasSignature = type.getCallSignatures().length + type.getConstructSignatures().length > 0;
  return isObjectType(type) && !hasSignature ? type : undefined;
}

export function isShapeCandidate(api: PublicApi, item: PublicExport): boolean {
  const { symbol } = item;
  const isTypeLike = (symbol.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias)) !== 0;
  const isClass = (symbol.flags & ts.SymbolFlags.Class) !== 0;
  if (!isTypeLike || isClass || !(symbol.declarations ?? []).every(isPlainDeclaration)) {
    return false;
  }
  const shape = declaredShape(api, symbol);
  if (shape === undefined) return false;
  const properties = api.program.getTypeChecker().getPropertiesOfType(shape);
  return properties.length >= MIN_SHAPE_MEMBERS && properties.every(isDeclared);
}

function memberKey(api: PublicApi, item: PublicExport): string {
  const checker = api.program.getTypeChecker();
  const names = checker
    .getPropertiesOfType(checker.getDeclaredTypeOfSymbol(item.symbol))
    .map((property) => property.getName());
  return JSON.stringify(names.toSorted(compareText));
}

function sameWriteability(
  checker: ts.TypeChecker,
  first: ts.ObjectType,
  second: ts.ObjectType,
): boolean {
  const writes = new Map(
    checker
      .getPropertiesOfType(first)
      .map((property) => [property.getName(), isReadOnly(property)]),
  );
  return checker
    .getPropertiesOfType(second)
    .every((property) => writes.get(property.getName()) === isReadOnly(property));
}

function sameShape(api: PublicApi, first: PublicExport, second: PublicExport): boolean {
  const checker = api.program.getTypeChecker();
  const left = declaredShape(api, first.symbol);
  const right = declaredShape(api, second.symbol);
  return (
    left !== undefined &&
    right !== undefined &&
    sameWriteability(checker, left, right) &&
    checker.isTypeAssignableTo(left, right) &&
    checker.isTypeAssignableTo(right, left)
  );
}

function duplicatesIn(api: PublicApi, bucket: readonly Group[]): readonly Draft[] {
  return bucket.flatMap((later, index) => {
    const earlier = bucket
      .slice(0, index)
      .find((candidate) => sameShape(api, candidate.first, later.first));
    return earlier === undefined
      ? []
      : [{ item: later.first, message: shapeMessage(earlier.first) }];
  });
}

function shapeDrafts(api: PublicApi, candidates: readonly Group[]): readonly Draft[] {
  const buckets = Map.groupBy(candidates, ({ first }) => memberKey(api, first));
  return [...buckets.values()].flatMap((bucket) => duplicatesIn(api, bucket));
}

function toFinding({ item, message }: Draft): ApiFinding {
  return {
    rule: NO_DUPLICATE_CONCEPT_RULE,
    packageName: item.entry.packageName,
    subpath: item.entry.subpath,
    exportName: item.name,
    file: item.file,
    line: item.line,
    name: item.name,
    message,
  };
}

function byPlace(first: ApiFinding, second: ApiFinding): number {
  const byFile = compareText(first.file, second.file);
  if (byFile !== 0) return byFile;
  const byLine = first.line - second.line;
  return byLine === 0 ? compareText(first.name, second.name) : byLine;
}

function siteOf(item: PublicExport): string {
  return JSON.stringify([item.entry.packageName, item.file, item.line, item.name]);
}

function conflictsWith(item: PublicExport, other: PublicExport): boolean {
  if (item.entry.packageName === other.entry.packageName) return false;
  return item.symbol !== other.symbol || (item.symbol.declarations?.length ?? 0) === 0;
}

function nameConflicts(items: readonly PublicExport[]): readonly Draft[] {
  const reported = new Map<string, Draft>();
  for (const bucket of Map.groupBy(items, ({ name }) => name).values()) {
    if (bucket.length < 2) continue;
    for (const item of bucket) {
      const site = siteOf(item);
      if (reported.has(site)) continue;
      const others = bucket.filter((other) => conflictsWith(item, other));
      if (others.length === 0) continue;
      const names = new Set(others.map(({ entry }) => entry.packageName));
      const peers = [...names].toSorted(compareText).join(', ');
      const label = `\`${item.name}\``;
      const message = `The exports of ${label} from ${item.entry.packageName} and ${peers} do not resolve to one declaration (PC-061). Remove the duplicate export of ${label}.`;
      reported.set(site, { item, message });
    }
  }
  return [...reported.values()];
}

function check(api: PublicApi): readonly ApiFinding[] {
  const items = publicExports(api);
  const collisions = nameConflicts(items);
  const sites = new Set(collisions.map(({ item }) => siteOf(item)));
  const groups = groupsOf(items);
  const byName = new Map(groups.map((group) => [group.symbol, group]));
  const named = groups.flatMap(secondNames);
  const namedSymbols = new Set(named.map(({ item }) => item.symbol));
  const aliased = groups
    .filter(({ symbol }) => !namedSymbols.has(symbol))
    .flatMap((group) => aliasDraft(api, byName, group));
  const reported = new Set([...named, ...aliased].map(({ item }) => item.symbol));
  const candidates = groups.filter(
    (group) => !reported.has(group.symbol) && isShapeCandidate(api, group.first),
  );
  const remaining = [...named, ...aliased, ...shapeDrafts(api, candidates)].filter(
    ({ item }) => !sites.has(siteOf(item)),
  );
  return [...collisions, ...remaining].map(toFinding).toSorted(byPlace);
}

export const noDuplicateConcept: ApiRule = { id: NO_DUPLICATE_CONCEPT_RULE, check };
