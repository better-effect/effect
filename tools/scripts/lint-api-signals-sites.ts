import ts from 'typescript';
import { isHidden, relativeFile } from './lint-api-symbols.ts';

export type SiteShape = 'callable' | 'callback';

export interface SignalParameter {
  readonly name: string;
  readonly index: number;
  readonly optional: boolean;
  readonly last: boolean;
}

export interface SignatureSite {
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
  readonly name: string;
  readonly shape: SiteShape;
  readonly file: string;
  readonly line: number;
  readonly signals: readonly SignalParameter[];
}

export const MAX_RECURSIVE_EXPANSIONS = 2000;
export const MAX_RECURSIVE_TYPES = 20_000;
export const MAX_RESOLVED_ALIASES = 100;

const SIGNAL_TYPE = 'AbortSignal';
const PACKAGES_FOLDER = 'packages';
const DEPENDENCY_FOLDER = 'node_modules';
const RECEIVER_PARAMETER = 'this';
const PLAIN_TYPE =
  ts.TypeFlags.StringLike |
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.ESSymbolLike |
  ts.TypeFlags.VoidLike |
  ts.TypeFlags.Null;

export type Binding = Pick<SignatureSite, 'packageName' | 'subpath' | 'exportName'>;

export type WalkStop = Binding & Pick<SignatureSite, 'file' | 'line'>;

export interface Exported {
  readonly binding: Binding;
  readonly declarations: readonly ts.Declaration[];
}

export interface Walk {
  readonly root: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly exported: ReadonlySet<ts.Declaration>;
  readonly visited: Map<ts.Declaration, Set<string>>;
  readonly sites: SignatureSite[];
  readonly seen: Set<string>;
  readonly queued: Map<Binding, number>;
  readonly stops: Map<Binding, WalkStop>;
}

export interface Place {
  readonly binding: Binding;
  readonly name: string;
  readonly claimed: ReadonlySet<ts.Node>;
}

export interface Lineage {
  readonly firsts: ReadonlyMap<ts.Symbol, ts.Type>;
  readonly origin: ts.Type | undefined;
}

export interface Shown {
  readonly place: Place;
  readonly type: ts.Type;
  readonly lineage: Lineage;
}

export function compareText(left: string, right: string): number {
  return left.localeCompare(right, 'en');
}

export function thenBy(first: number, next: () => number): number {
  return first === 0 ? next() : first;
}

export function isOurs(root: string, node: ts.Node): boolean {
  const segments = relativeFile(root, node.getSourceFile().fileName).split('/');
  return segments[0] === PACKAGES_FOLDER && !segments.includes(DEPENDENCY_FOLDER);
}

export function isSkipped(node: ts.Node): boolean {
  if (ts.isSetAccessorDeclaration(node) || ts.isClassStaticBlockDeclaration(node)) return true;
  if (!ts.isClassElement(node)) return false;
  return isHidden(node) || (node.name !== undefined && ts.isPrivateIdentifier(node.name));
}

const hasBody = (node: ts.Node): boolean => 'body' in node && node.body !== undefined;

function overloadKey(node: ts.Node): string | undefined {
  const overloadable =
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node);
  if (!overloadable) return undefined;
  const isStatic = (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Static) !== 0;
  return `${String(node.kind)} ${String(isStatic)} ${ts.getNameOfDeclaration(node)?.getText() ?? ''}`;
}

export function withoutImplementations<T extends ts.Node>(nodes: readonly T[]): readonly T[] {
  const overloaded = new Set(nodes.filter((node) => !hasBody(node)).map(overloadKey));
  return nodes.filter((node) => {
    const key = overloadKey(node);
    return key === undefined || !hasBody(node) || !overloaded.has(key);
  });
}

function isPlatformSignal(walk: Walk, type: ts.Type): boolean {
  const symbol = type.getSymbol();
  if (symbol?.name !== SIGNAL_TYPE) return false;
  return (symbol.declarations ?? []).some((node) =>
    walk.program.isSourceFileDefaultLibrary(node.getSourceFile()),
  );
}

export function isSignal(walk: Walk, type: ts.Type, seen: Set<ts.Type> = new Set()): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  if (type.isUnionOrIntersection()) {
    return type.types.some((member) => isSignal(walk, member, seen));
  }
  if ((type.flags & ts.TypeFlags.TypeParameter) === 0) return isPlatformSignal(walk, type);
  const constraint = walk.checker.getBaseConstraintOfType(type);
  return constraint !== undefined && isSignal(walk, constraint, seen);
}

function isUnbound(walk: Walk, type: ts.Type): boolean {
  if ((type.flags & ts.TypeFlags.Instantiable) === 0) return false;
  const constraint = walk.checker.getBaseConstraintOfType(type);
  return constraint === undefined || !isSignal(walk, constraint);
}

function holdsNoSignal(walk: Walk, type: ts.Type): boolean {
  if (isUnbound(walk, type) || (type.flags & PLAIN_TYPE) !== 0) return true;
  return walk.checker.isTupleType(type) || walk.checker.isArrayType(type);
}

export function isTypeReference(type: ts.Type): type is ts.TypeReference {
  if (!('objectFlags' in type) || typeof type.objectFlags !== 'number') return false;
  return (type.objectFlags & ts.ObjectFlags.Reference) !== 0;
}

export function typeArgumentsOf(walk: Walk, type: ts.Type): readonly ts.Type[] {
  if (type.aliasTypeArguments !== undefined) return type.aliasTypeArguments;
  return isTypeReference(type) ? walk.checker.getTypeArguments(type) : [];
}

export function boundArgumentsOf(walk: Walk, type: ts.Type): readonly ts.Type[] {
  const own = isTypeReference(type) ? walk.checker.getTypeArguments(type) : [];
  return [...typeArgumentsOf(walk, type), ...own];
}

export function passedWithin(walk: Walk, whole: ts.Type): ReadonlySet<ts.Type> {
  const parts = new Set(typeArgumentsOf(walk, whole));
  for (const part of parts) {
    for (const inner of typeArgumentsOf(walk, part)) parts.add(inner);
  }
  return parts;
}

function aliasedElementsOf(walk: Walk, type: ts.Type): readonly ts.Type[] {
  if (type.aliasTypeArguments === undefined || !isTypeReference(type)) return [];
  const { checker } = walk;
  const listed = checker.isTupleType(type) || checker.isArrayType(type);
  return listed ? checker.getTypeArguments(type) : [];
}

function isNewGrowth(
  walk: Walk,
  first: ts.Type | undefined,
  part: ts.Type,
  elements: readonly ts.Type[],
): boolean {
  return elements.length > 0 && first !== undefined && !passedWithin(walk, first).has(part);
}

type NamedTypeNode = ts.TypeReferenceNode | ts.ImportTypeNode;

function namedTypesIn(node: ts.TypeNode): readonly NamedTypeNode[] {
  if (ts.isTypeReferenceNode(node) || ts.isImportTypeNode(node)) return [node];
  if (ts.isParenthesizedTypeNode(node)) return namedTypesIn(node.type);
  if (!ts.isUnionTypeNode(node) && !ts.isIntersectionTypeNode(node)) return [];
  return node.types.flatMap(namedTypesIn);
}

type GenericDeclaration = ts.TypeAliasDeclaration | ts.InterfaceDeclaration | ts.ClassDeclaration;

function genericDeclarationOf(
  walk: Walk,
  symbol: ts.Symbol | undefined,
): GenericDeclaration | undefined {
  if (symbol === undefined) return undefined;
  const imported = (symbol.flags & ts.SymbolFlags.Alias) !== 0;
  const target = imported ? walk.checker.getAliasedSymbol(symbol) : symbol;
  return target.declarations?.find(
    (declaration): declaration is GenericDeclaration =>
      ts.isTypeAliasDeclaration(declaration) ||
      ts.isInterfaceDeclaration(declaration) ||
      ts.isClassDeclaration(declaration),
  );
}

function aliasDeclarationOf(
  walk: Walk,
  symbol: ts.Symbol | undefined,
): ts.TypeAliasDeclaration | undefined {
  const declaration = genericDeclarationOf(walk, symbol);
  return declaration !== undefined && ts.isTypeAliasDeclaration(declaration)
    ? declaration
    : undefined;
}

function targetOf(walk: Walk, node: NamedTypeNode): GenericDeclaration | undefined {
  const name = ts.isTypeReferenceNode(node) ? node.typeName : node.qualifier;
  if (name === undefined) return undefined;
  return genericDeclarationOf(walk, walk.checker.getSymbolAtLocation(name));
}

export function suppliedArgumentsOf(walk: Walk, whole: ts.Type): readonly ts.Type[] {
  const own = aliasDeclarationOf(walk, whole.aliasSymbol);
  const followed = new Set(own === undefined ? [] : [own]);
  const supplied: ts.TypeNode[] = [];
  for (const declaration of followed) {
    for (const node of namedTypesIn(declaration.type)) {
      const written = node.typeArguments ?? [];
      const target = targetOf(walk, node);
      const omitted = target?.typeParameters?.slice(written.length) ?? [];
      supplied.push(...written, ...omitted.flatMap((parameter) => parameter.default ?? []));
      if (target !== undefined && ts.isTypeAliasDeclaration(target)) followed.add(target);
    }
  }
  return supplied.map((node) => walk.checker.getTypeFromTypeNode(node));
}

function referencedBy(walk: Walk, roots: readonly ts.Type[]): readonly ts.Type[] {
  const found = new Map<ts.Type, Lineage['firsts']>(roots.map((root) => [root, new Map()]));
  let grown = 0;
  for (const [part, firsts] of found) {
    const alias = part.aliasSymbol;
    const first = alias === undefined ? undefined : firsts.get(alias);
    const elements = aliasedElementsOf(walk, part);
    const grows = isNewGrowth(walk, first, part, elements);
    grown += grows ? 1 : 0;
    const followed = grows && grown > MAX_RESOLVED_ALIASES ? [] : elements;
    const below =
      alias === undefined || first !== undefined ? firsts : new Map([...firsts, [alias, part]]);
    for (const inner of [...typeArgumentsOf(walk, part), ...followed]) {
      if (!found.has(inner)) found.set(inner, below);
    }
  }
  return [...found.keys()];
}

export function startsOpen(walk: Walk, whole: ts.Type): boolean {
  const bound = boundArgumentsOf(walk, whole);
  if (!referencedBy(walk, bound).some((part) => isUnbound(walk, part))) return false;
  const parts = referencedBy(walk, [...bound, ...suppliedArgumentsOf(walk, whole)]);
  return parts.every((part) => holdsNoSignal(walk, part));
}

function parameterType(
  walk: Walk,
  parameter: ts.ParameterDeclaration,
  exposed: ts.Symbol | undefined,
): ts.Type {
  return exposed === undefined
    ? walk.checker.getTypeAtLocation(parameter)
    : walk.checker.getTypeOfSymbol(exposed);
}

function signalsOf(
  walk: Walk,
  node: ts.SignatureDeclaration,
  signature: ts.Signature | undefined,
): readonly SignalParameter[] {
  const parameters = node.parameters.filter(
    (parameter) => parameter.name.getText() !== RECEIVER_PARAMETER,
  );
  const exposed = signature?.getParameters();
  return parameters.flatMap((parameter, index) => {
    if (!isSignal(walk, parameterType(walk, parameter, exposed?.[index]))) return [];
    const optional = parameter.questionToken !== undefined || parameter.initializer !== undefined;
    const last = index === parameters.length - 1;
    return [{ name: parameter.name.getText(), index, optional, last }];
  });
}

function positionOf(root: string, node: ts.Node): Pick<SignatureSite, 'file' | 'line'> {
  const source = node.getSourceFile();
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { file: relativeFile(root, source.fileName), line: line + 1 };
}

export function addStop(walk: Walk, binding: Binding, at: ts.Node): void {
  if (walk.stops.has(binding)) return;
  walk.stops.set(binding, { ...binding, ...positionOf(walk.root, at) });
}

export function addSite(
  walk: Walk,
  place: Place,
  node: ts.SignatureDeclaration,
  shape: SiteShape,
  signature?: ts.Signature,
): void {
  const signals = signalsOf(walk, node, signature);
  const key = [
    place.binding.packageName,
    place.binding.subpath,
    place.binding.exportName,
    String(node.pos),
    node.getSourceFile().fileName,
    JSON.stringify(signals),
  ].join(' ');
  if (walk.seen.has(key)) return;
  walk.seen.add(key);
  walk.sites.push({
    ...place.binding,
    name: place.name,
    shape,
    ...positionOf(walk.root, node),
    signals,
  });
}

export function shapeOf(node: ts.SignatureDeclaration): SiteShape | undefined {
  const callable =
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isConstructorDeclaration(node);
  if (callable) return 'callable';
  const callback =
    ts.isFunctionTypeNode(node) ||
    ts.isConstructorTypeNode(node) ||
    ts.isCallSignatureDeclaration(node) ||
    ts.isConstructSignatureDeclaration(node);
  return callback ? 'callback' : undefined;
}
