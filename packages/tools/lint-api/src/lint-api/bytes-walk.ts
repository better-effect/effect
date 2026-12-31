import ts from 'typescript';
import { propertyOf } from '@better-effect/kernel/guards';
import type { ApiEntry, PublicApi } from '../lint-api-types.ts';
import { ancestorOf, isHidden, publicEntryExports } from '../lint-api-symbols.ts';

export type Direction = 'in' | 'out';

export type Position =
  | 'value'
  | 'return'
  | 'callback parameter'
  | 'property'
  | 'consumer type argument'
  | 'base type';

export interface Spot {
  readonly direction: Direction;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly position: Position;
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
}

export interface BinaryPlace {
  readonly spot: Spot;
  readonly binaries: Set<string>;
}

export interface Walk {
  readonly root: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly visited: Map<ts.Type, Set<string>>;
  readonly opened: { readonly type: ts.Type; readonly direction: Direction }[];
  readonly places: Map<string, BinaryPlace>;
  readonly reached: Set<ts.Symbol>;
  readonly recursive: Map<ts.TypeAliasDeclaration, boolean>;
}

export type Origin = 'library' | 'node' | 'dependency' | 'own';

export const NODE_TYPES_SEGMENT = '/node_modules/@types/node/';

export const DEPENDENCY_SEGMENT = '/node_modules/';

const PRIVATE_NAME_PREFIX = '__#';

export function isPublicMember(property: ts.Symbol): boolean {
  if (String(property.escapedName).startsWith(PRIVATE_NAME_PREFIX)) return false;
  return !(property.declarations ?? []).some(isHidden);
}

export function originOf(walk: Walk, symbol: ts.Symbol | undefined): Origin {
  const sources = (symbol?.declarations ?? []).map((declaration) => declaration.getSourceFile());
  if (sources.some((source) => walk.program.isSourceFileDefaultLibrary(source))) return 'library';
  if (sources.some((source) => source.fileName.includes(NODE_TYPES_SEGMENT))) return 'node';
  const dependency = sources.some((source) => source.fileName.includes(DEPENDENCY_SEGMENT));
  return dependency ? 'dependency' : 'own';
}

export function isObjectType(type: ts.Type): type is ts.ObjectType {
  return (type.flags & ts.TypeFlags.Object) !== 0;
}

function isReference(type: ts.Type): type is ts.TypeReference {
  return isObjectType(type) && (type.objectFlags & ts.ObjectFlags.Reference) !== 0;
}

export function referenceArguments(walk: Walk, type: ts.Type): readonly ts.Type[] {
  return isReference(type) ? walk.checker.getTypeArguments(type) : [];
}

export const ALIAS_CARRIERS: readonly ((node: ts.Node) => readonly ts.Node[])[] = Object.freeze([
  (node: ts.Node) =>
    ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node) ? node.types : [],
  (node: ts.Node) =>
    ts.isParenthesizedTypeNode(node) || ts.isNamedTupleMember(node) || ts.isTypeOperatorNode(node)
      ? [node.type]
      : [],
  (node: ts.Node) => (ts.isArrayTypeNode(node) ? [node.elementType] : []),
  (node: ts.Node) => (ts.isTupleTypeNode(node) ? node.elements : []),
]);

function referencedName(node: ts.Node): ts.Node | undefined {
  if (ts.isTypeReferenceNode(node)) return node.typeName;
  if (ts.isExpressionWithTypeArguments(node)) return node.expression;
  return ts.isImportTypeNode(node) ? node.qualifier : undefined;
}

function writtenArguments(node: ts.Node): readonly ts.Node[] {
  const written =
    ts.isTypeReferenceNode(node) ||
    ts.isImportTypeNode(node) ||
    ts.isExpressionWithTypeArguments(node);
  return written ? (node.typeArguments ?? []) : [];
}

function typeAliasAt(walk: Walk, name: ts.Node): ts.Symbol | undefined {
  const found = walk.checker.getSymbolAtLocation(name);
  if (found === undefined) return undefined;
  const symbol =
    (found.flags & ts.SymbolFlags.Alias) === 0 ? found : walk.checker.getAliasedSymbol(found);
  return (symbol.flags & ts.SymbolFlags.TypeAlias) === 0 ? undefined : symbol;
}

function noteAlias(walk: Walk, name: ts.Node): void {
  const symbol = typeAliasAt(walk, name);
  if (symbol === undefined || walk.reached.has(symbol) || originOf(walk, symbol) !== 'own') return;
  walk.reached.add(symbol);
  for (const declaration of symbol.declarations ?? []) {
    if (ts.isTypeAliasDeclaration(declaration)) noteAliases(walk, declaration.type);
  }
}

export function noteAliases(walk: Walk, node: ts.Node | undefined): void {
  if (node === undefined) return;
  const name = referencedName(node);
  if (name !== undefined) noteAlias(walk, name);
  const inner = [...writtenArguments(node), ...ALIAS_CARRIERS.flatMap((carrier) => carrier(node))];
  for (const child of inner) noteAliases(walk, child);
}

export interface Carried {
  readonly type: ts.Type;
  readonly given: ReadonlyMap<ts.Type, Carried>;
}

interface Expansion {
  readonly node: ts.Node;
  readonly alias: ts.TypeAliasDeclaration;
}

type CarriedVisits = Readonly<Record<Direction, Map<Carried['given'], Set<ts.Type>>>>;

export interface CarriedTrail {
  readonly visits: CarriedVisits;
  readonly path: readonly Expansion[];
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

export function firstCarriedVisit(
  visits: CarriedVisits,
  { type, given }: Carried,
  direction: Direction,
): boolean {
  const seen = visits[direction].get(given) ?? new Set<ts.Type>();
  visits[direction].set(given, seen);
  if (seen.has(type)) return false;
  seen.add(type);
  return true;
}

function namedAliases(walk: Walk, node: ts.Node): readonly ts.TypeAliasDeclaration[] {
  const name = referencedName(node);
  const symbol = name === undefined ? undefined : typeAliasAt(walk, name);
  const own = (symbol?.declarations ?? []).filter(ts.isTypeAliasDeclaration);
  const inner: ts.TypeAliasDeclaration[] = [];
  ts.forEachChild(node, (child) => {
    inner.push(...namedAliases(walk, child));
  });
  return [...own, ...inner];
}

function namesItself(walk: Walk, alias: ts.TypeAliasDeclaration): boolean {
  const reached = new Set(namedAliases(walk, alias.type));
  for (const next of reached) {
    for (const named of namedAliases(walk, next.type)) reached.add(named);
  }
  return reached.has(alias);
}

function isRecursive(walk: Walk, alias: ts.TypeAliasDeclaration): boolean {
  const known = walk.recursive.get(alias) ?? namesItself(walk, alias);
  walk.recursive.set(alias, known);
  return known;
}

function growingExpansion(walk: Walk, type: ts.Type): Expansion | undefined {
  const node = isReference(type) ? type.node : undefined;
  if (node === undefined) return undefined;
  const alias = ancestorOf(node, ts.isTypeAliasDeclaration);
  if (alias?.typeParameters === undefined) return undefined;
  return isRecursive(walk, alias) ? { node, alias } : undefined;
}

export function expandedPath(
  walk: Walk,
  path: CarriedTrail['path'],
  type: ts.Type,
): CarriedTrail['path'] {
  const next = growingExpansion(walk, type);
  if (next === undefined) return path;
  const last = path.at(-1);
  const inside =
    last !== undefined &&
    ts.findAncestor(next.node.parent, (ancestor) => ancestor === last.node) !== undefined;
  return [...(inside ? path.slice(0, -1) : path), next];
}

export function repeatedExpansions(path: CarriedTrail['path']): number {
  return path.length - new Set(path.map(({ alias }) => alias)).size;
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

function isNodeValue(value: unknown): value is ts.Node {
  return typeof value === 'object' && value !== null && 'kind' in value && 'pos' in value;
}

export function writtenType(
  declaration: ts.Node | undefined,
  key: 'type' | 'constraint' | 'default' = 'type',
): ts.TypeNode | undefined {
  const found = propertyOf(declaration, key, isNodeValue);
  return found !== undefined && ts.isTypeNode(found) ? found : undefined;
}

export interface PublicRoot {
  readonly entry: ApiEntry;
  readonly name: string;
  readonly target: ts.Symbol;
  readonly declaration: ts.Declaration | undefined;
  readonly value: boolean;
}

function rootOf(entry: ApiEntry, name: string, target: ts.Symbol, value: boolean): PublicRoot {
  return {
    entry,
    name,
    target,
    declaration: target.valueDeclaration ?? target.declarations?.[0],
    value,
  };
}

export function publicRoots(api: PublicApi): readonly PublicRoot[] {
  const listed = publicEntryExports(api.program, api.entries);
  const values = listed
    .filter(
      ({ exported }) => exported.value && (exported.target.flags & ts.SymbolFlags.Value) !== 0,
    )
    .map(({ entry, exported }) => rootOf(entry, exported.name, exported.target, true));
  const types = listed
    .filter(({ exported }) => (exported.target.flags & ts.SymbolFlags.Type) !== 0)
    .map(({ entry, exported }) => rootOf(entry, exported.name, exported.target, false));
  return [...values, ...types];
}
