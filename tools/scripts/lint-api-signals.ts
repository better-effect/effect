// The signature sites of the public declarations: where a signature is written and which of its parameters
// is an AbortSignal. The signal rules of the API check share it. The walk reads the written syntax: it
// starts at every public export, follows type references into our own declarations and never enters a
// function body or a library.
import path from 'node:path';
import ts from 'typescript';
import type { ApiEntry, PublicApi } from './lint-api.ts';

/** `callable` is something users call; `callback` is something we call. */
export type SiteShape = 'callable' | 'callback';

/** One parameter of a site whose type is the platform's AbortSignal. */
export interface SignalParameter {
  readonly name: string;
  /** 0-based position among the parameters of the signature, a `this` parameter not counted. */
  readonly index: number;
  readonly optional: boolean;
  /** True when it is the last parameter. */
  readonly last: boolean;
}

/** One written signature and the public binding that exposes it. */
export interface SignatureSite {
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
  readonly name: string;
  readonly shape: SiteShape;
  /** Path of the declaring file, relative to the root, with `/` separators. */
  readonly file: string;
  /** 1-based line of the signature. */
  readonly line: number;
  readonly signals: readonly SignalParameter[];
}

const SIGNAL_TYPE = 'AbortSignal';
const PACKAGES_FOLDER = 'packages';
const DEPENDENCY_FOLDER = 'node_modules';
const RECEIVER_PARAMETER = 'this';

/** The public export a walk started at. */
type Binding = Pick<SignatureSite, 'packageName' | 'subpath' | 'exportName'>;

/** One public export and the declarations behind it. */
interface Exported {
  readonly binding: Binding;
  readonly declarations: readonly ts.Declaration[];
}

/** What one run of the walk reads and collects. */
interface Walk {
  readonly root: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  /** Declarations that are public exports: a reference to one is not walked, it has its own binding. */
  readonly exported: ReadonlySet<ts.Declaration>;
  /** Per referenced declaration, the bindings it was walked for. */
  readonly visited: Map<ts.Declaration, Set<string>>;
  readonly sites: SignatureSite[];
}

/** Where the walk stands. */
interface Place {
  readonly binding: Binding;
  /** Name of a signature written here. */
  readonly name: string;
  /** Signatures already listed as callable: not listed again as callbacks. */
  readonly claimed: ReadonlySet<ts.Node>;
}

function relativeFile(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, 'en');
}

function isHidden(declaration: ts.Declaration): boolean {
  const flags = ts.getCombinedModifierFlags(declaration);
  return (flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0;
}

/** True for a node written in one of our packages, not in a dependency or a library. */
function isOurs(root: string, node: ts.Node): boolean {
  const segments = relativeFile(root, node.getSourceFile().fileName).split('/');
  return segments[0] === PACKAGES_FOLDER && !segments.includes(DEPENDENCY_FOLDER);
}

/** Class members users cannot reach, and positions that hold no signature of ours. */
function isSkipped(node: ts.Node): boolean {
  if (ts.isSetAccessorDeclaration(node) || ts.isClassStaticBlockDeclaration(node)) return true;
  if (!ts.isClassElement(node)) return false;
  return isHidden(node) || (node.name !== undefined && ts.isPrivateIdentifier(node.name));
}

const hasBody = (node: ts.Node): boolean => 'body' in node && node.body !== undefined;

/** What the declarations of one overload set share; undefined for a node that cannot be overloaded. */
function overloadKey(node: ts.Node): string | undefined {
  const overloadable =
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node);
  if (!overloadable) return undefined;
  const isStatic = (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Static) !== 0;
  return `${String(node.kind)} ${String(isStatic)} ${ts.getNameOfDeclaration(node)?.getText() ?? ''}`;
}

/** The nodes without the implementation of an overload set: callers cannot use its signature. */
function withoutImplementations<T extends ts.Node>(nodes: readonly T[]): readonly T[] {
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

/** True for the platform signal, also as a member of a union or intersection or as a constraint. */
function isSignal(walk: Walk, type: ts.Type, seen: Set<ts.Type> = new Set()): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  if (type.isUnionOrIntersection()) {
    return type.types.some((member) => isSignal(walk, member, seen));
  }
  if ((type.flags & ts.TypeFlags.TypeParameter) === 0) return isPlatformSignal(walk, type);
  const constraint = walk.checker.getBaseConstraintOfType(type);
  return constraint !== undefined && isSignal(walk, constraint, seen);
}

function signalsOf(walk: Walk, node: ts.SignatureDeclaration): readonly SignalParameter[] {
  const parameters = node.parameters.filter(
    (parameter) => parameter.name.getText() !== RECEIVER_PARAMETER,
  );
  return parameters.flatMap((parameter, index) => {
    if (!isSignal(walk, walk.checker.getTypeAtLocation(parameter))) return [];
    const optional = parameter.questionToken !== undefined || parameter.initializer !== undefined;
    const last = index === parameters.length - 1;
    return [{ name: parameter.name.getText(), index, optional, last }];
  });
}

function addSite(walk: Walk, place: Place, node: ts.SignatureDeclaration, shape: SiteShape): void {
  const source = node.getSourceFile();
  walk.sites.push({
    ...place.binding,
    name: place.name,
    shape,
    file: relativeFile(walk.root, source.fileName),
    line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
    signals: signalsOf(walk, node),
  });
}

/** Method syntax, functions and constructors are called by users; a written function type by us. */
function shapeOf(node: ts.SignatureDeclaration): SiteShape | undefined {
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

/** Lists one signature, if it is a site, and walks its types; never its body. */
function visitSignature(
  walk: Walk,
  place: Place,
  node: ts.SignatureDeclaration,
  shape: SiteShape | undefined,
): void {
  if (shape !== undefined && !place.claimed.has(node)) addSite(walk, place, node, shape);
  for (const parameter of node.typeParameters ?? []) visit(walk, place, parameter);
  for (const parameter of node.parameters) {
    const name = `${place.name}(${parameter.name.getText()})`;
    if (parameter.type !== undefined) visit(walk, { ...place, name }, parameter.type);
  }
  if (node.type !== undefined) visit(walk, place, node.type);
}

/** A function written as the value of a declaration without a type: users call it. */
function visitValue(walk: Walk, place: Place, value: ts.Expression | undefined): void {
  if (value === undefined) return;
  if (!ts.isArrowFunction(value) && !ts.isFunctionExpression(value)) return;
  visitSignature(walk, place, value, 'callable');
}

/** Lists the call signatures of a variable's declared type, where they are written. */
function addDeclaredCalls(walk: Walk, place: Place, type: ts.TypeNode): readonly ts.Node[] {
  const declared = walk.checker.getNonNullableType(walk.checker.getTypeFromTypeNode(type));
  const written = walk.checker
    .getSignaturesOfType(declared, ts.SignatureKind.Call)
    .map((signature) => signature.declaration)
    .filter((node) => node !== undefined && !ts.isJSDocSignature(node))
    .filter((node) => isOurs(walk.root, node) && !isSkipped(node));
  for (const node of written) addSite(walk, place, node, 'callable');
  return written;
}

function visitVariable(walk: Walk, place: Place, node: ts.VariableDeclaration): void {
  if (node.type === undefined) {
    visitValue(walk, place, node.initializer);
    return;
  }
  const claimed = new Set([...place.claimed, ...addDeclaredCalls(walk, place, node.type)]);
  visit(walk, { ...place, claimed }, node.type);
}

function visitProperty(walk: Walk, place: Place, node: ts.PropertyDeclaration): void {
  if (node.type === undefined) visitValue(walk, place, node.initializer);
  else visit(walk, place, node.type);
}

function memberName(owner: string, member: ts.ClassElement | ts.TypeElement): string {
  if (ts.isConstructorDeclaration(member)) return `${owner}.constructor`;
  return member.name === undefined ? owner : `${owner}.${member.name.getText()}`;
}

type Container = ts.ClassDeclaration | ts.InterfaceDeclaration | ts.TypeLiteralNode;

function isContainer(node: ts.Node): node is Container {
  return (
    ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node)
  );
}

function visitContainer(walk: Walk, place: Place, node: Container): void {
  if (!ts.isTypeLiteralNode(node)) {
    for (const parameter of node.typeParameters ?? []) visit(walk, place, parameter);
    for (const clause of node.heritageClauses ?? []) visit(walk, place, clause);
  }
  const members: readonly (ts.ClassElement | ts.TypeElement)[] = [...node.members];
  for (const member of withoutImplementations(members)) {
    visit(walk, { ...place, name: memberName(place.name, member) }, member);
  }
}

/** The name a type reference, heritage clause, `typeof` query or import type points with. */
function referenceOf(node: ts.Node): ts.Node | undefined {
  if (ts.isTypeReferenceNode(node)) return node.typeName;
  if (ts.isExpressionWithTypeArguments(node)) return node.expression;
  if (ts.isTypeQueryNode(node)) return node.exprName;
  return ts.isImportTypeNode(node) ? node.qualifier : undefined;
}

function resolved(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Symbol {
  return (symbol.flags & ts.SymbolFlags.Alias) === 0 ? symbol : checker.getAliasedSymbol(symbol);
}

/** True the first time this declaration is reached for this binding, so cycles end. */
function isFirstVisit(walk: Walk, declaration: ts.Declaration, binding: Binding): boolean {
  const key = [binding.packageName, binding.subpath, binding.exportName].join(' ');
  const bindings = walk.visited.get(declaration) ?? new Set<string>();
  if (bindings.has(key)) return false;
  walk.visited.set(declaration, bindings.add(key));
  return true;
}

/** Walks a declaration of ours that no export names, for the binding that reaches it. */
function reach(walk: Walk, place: Place, declaration: ts.Declaration): void {
  if (ts.isTypeParameterDeclaration(declaration) || ts.isParameter(declaration)) return;
  if (ts.isSourceFile(declaration) || walk.exported.has(declaration)) return;
  if (!isOurs(walk.root, declaration) || !isFirstVisit(walk, declaration, place.binding)) return;
  const name = ts.getNameOfDeclaration(declaration)?.getText() ?? place.name;
  visit(walk, { ...place, name }, declaration);
}

function follow(walk: Walk, place: Place, reference: ts.Node): void {
  const symbol = walk.checker.getSymbolAtLocation(reference);
  if (symbol === undefined) return;
  const declarations = resolved(walk.checker, symbol).declarations ?? [];
  for (const declaration of withoutImplementations(declarations)) reach(walk, place, declaration);
}

function visitChildren(walk: Walk, place: Place, node: ts.Node): void {
  ts.forEachChild(node, (child) => {
    visit(walk, place, child);
  });
}

function visit(walk: Walk, place: Place, node: ts.Node): void {
  if (isSkipped(node)) return;
  const reference = referenceOf(node);
  if (reference !== undefined) follow(walk, place, reference);
  if (ts.isVariableDeclaration(node)) visitVariable(walk, place, node);
  else if (ts.isPropertyDeclaration(node)) visitProperty(walk, place, node);
  else if (ts.isFunctionLike(node)) visitSignature(walk, place, node, shapeOf(node));
  else if (isContainer(node)) visitContainer(walk, place, node);
  else visitChildren(walk, place, node);
}

function exportsOf(program: ts.Program, entry: ApiEntry): readonly Exported[] {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry.file);
  const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) return [];
  const { packageName, subpath } = entry;
  return checker.getExportsOfModule(moduleSymbol).map((symbol) => ({
    binding: { packageName, subpath, exportName: symbol.name },
    declarations: resolved(checker, symbol).declarations ?? [],
  }));
}

/** The signature sites of every public binding, sorted by file, line and name. */
export function publicSignatureSites(api: PublicApi): readonly SignatureSite[] {
  const { root, program } = api;
  const exports = api.entries.flatMap((entry) => exportsOf(program, entry));
  const walk: Walk = {
    root,
    program,
    checker: program.getTypeChecker(),
    exported: new Set(exports.flatMap((found) => found.declarations)),
    visited: new Map(),
    sites: [],
  };
  for (const { binding, declarations } of exports) {
    const place: Place = { binding, name: binding.exportName, claimed: new Set() };
    const ours = declarations.filter((node) => isOurs(root, node));
    for (const declaration of withoutImplementations(ours)) visit(walk, place, declaration);
  }
  return walk.sites.toSorted(
    (left, right) =>
      compareText(left.file, right.file) ||
      left.line - right.line ||
      compareText(left.name, right.name),
  );
}
