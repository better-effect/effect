import path from 'node:path';
import ts from 'typescript';
import {
  isConstructorDeclaration,
  isMethodDeclaration,
  modifierFlagsOf,
  nameOfDeclaration,
} from './airlocks/ts-nodes.ts';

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

const SIGNAL_TYPE = 'AbortSignal';
const PACKAGES_FOLDER = 'packages';
const DEPENDENCY_FOLDER = 'node_modules';
const RECEIVER_PARAMETER = 'this';

export type Binding = Pick<SignatureSite, 'packageName' | 'subpath' | 'exportName'>;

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

function relativeFile(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

export function compareText(left: string, right: string): number {
  return left.localeCompare(right, 'en');
}

export function thenBy(first: number, next: () => number): number {
  return first === 0 ? next() : first;
}

function isHidden(declaration: ts.Declaration): boolean {
  const flags = modifierFlagsOf(declaration);
  return (flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0;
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
    ts.isFunctionDeclaration(node) || isMethodDeclaration(node) || isConstructorDeclaration(node);
  if (!overloadable) return undefined;
  const isStatic = (modifierFlagsOf(node) & ts.ModifierFlags.Static) !== 0;
  return `${String(node.kind)} ${String(isStatic)} ${nameOfDeclaration(node)?.getText() ?? ''}`;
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

export function addSite(
  walk: Walk,
  place: Place,
  node: ts.SignatureDeclaration,
  shape: SiteShape,
  signature?: ts.Signature,
): void {
  const source = node.getSourceFile();
  const signals = signalsOf(walk, node, signature);
  const key = [
    place.binding.packageName,
    place.binding.subpath,
    place.binding.exportName,
    String(node.pos),
    source.fileName,
    JSON.stringify(signals),
  ].join(' ');
  if (walk.seen.has(key)) return;
  walk.seen.add(key);
  walk.sites.push({
    ...place.binding,
    name: place.name,
    shape,
    file: relativeFile(walk.root, source.fileName),
    line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
    signals,
  });
}

export function shapeOf(node: ts.SignatureDeclaration): SiteShape | undefined {
  const callable =
    ts.isFunctionDeclaration(node) ||
    isMethodDeclaration(node) ||
    ts.isMethodSignature(node) ||
    isConstructorDeclaration(node);
  if (callable) return 'callable';
  const callback =
    ts.isFunctionTypeNode(node) ||
    ts.isConstructorTypeNode(node) ||
    ts.isCallSignatureDeclaration(node) ||
    ts.isConstructSignatureDeclaration(node);
  return callback ? 'callback' : undefined;
}
