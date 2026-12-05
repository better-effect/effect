import path from 'node:path';
import ts from 'typescript';
import {
  isConstructorDeclaration,
  isMethodDeclaration,
  modifierFlagsOf,
  nameOfDeclaration,
} from './airlocks/ts-nodes.ts';
import type { ApiEntry, PublicApi } from './lint-api.ts';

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

type Binding = Pick<SignatureSite, 'packageName' | 'subpath' | 'exportName'>;

interface Exported {
  readonly binding: Binding;
  readonly declarations: readonly ts.Declaration[];
}

interface Walk {
  readonly root: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly exported: ReadonlySet<ts.Declaration>;
  readonly visited: Map<ts.Declaration, Set<string>>;
  readonly sites: SignatureSite[];
  readonly seen: Set<string>;
}

interface Place {
  readonly binding: Binding;
  readonly name: string;
  readonly claimed: ReadonlySet<ts.Node>;
}

interface Lineage {
  readonly firsts: ReadonlyMap<ts.Symbol, ts.Type>;
  readonly origin: ts.Type | undefined;
}

interface Shown {
  readonly place: Place;
  readonly type: ts.Type;
  readonly lineage: Lineage;
}

function relativeFile(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, 'en');
}

function isHidden(declaration: ts.Declaration): boolean {
  const flags = modifierFlagsOf(declaration);
  return (flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0;
}

function isOurs(root: string, node: ts.Node): boolean {
  const segments = relativeFile(root, node.getSourceFile().fileName).split('/');
  return segments[0] === PACKAGES_FOLDER && !segments.includes(DEPENDENCY_FOLDER);
}

function isSkipped(node: ts.Node): boolean {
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

function addSite(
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

function shapeOf(node: ts.SignatureDeclaration): SiteShape | undefined {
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

function visitValue(walk: Walk, place: Place, value: ts.Expression | undefined): void {
  if (value === undefined) return;
  if (!ts.isArrowFunction(value) && !ts.isFunctionExpression(value)) return;
  visitSignature(walk, place, value, 'callable');
}

function addTypeSignatures(
  walk: Walk,
  place: Place,
  signatures: readonly ts.Signature[],
  shape: SiteShape | undefined,
): readonly ts.Node[] {
  return signatures.flatMap((signature) => {
    const node = signature.declaration;
    if (node === undefined || ts.isJSDocSignature(node)) return [];
    if (!isOurs(walk.root, node) || isSkipped(node) || place.claimed.has(node)) return [];
    const found = shape ?? shapeOf(node);
    if (found === undefined) return [];
    addSite(walk, place, node, found, signature);
    return [node];
  });
}

function addDeclaredCalls(walk: Walk, place: Place, type: ts.TypeNode): readonly ts.Node[] {
  const declared = walk.checker.getNonNullableType(walk.checker.getTypeFromTypeNode(type));
  return addTypeSignatures(walk, place, declared.getCallSignatures(), 'callable');
}

function isTypeReference(type: ts.Type): type is ts.TypeReference {
  if (!('objectFlags' in type) || typeof type.objectFlags !== 'number') return false;
  return (type.objectFlags & ts.ObjectFlags.Reference) !== 0;
}

type Inner = readonly [name: string, type: ts.Type];

function typeArgumentsOf(walk: Walk, type: ts.Type): readonly ts.Type[] {
  if (type.aliasTypeArguments !== undefined) return type.aliasTypeArguments;
  return isTypeReference(type) ? walk.checker.getTypeArguments(type) : [];
}

function bindsNothing(walk: Walk, type: ts.Type): boolean {
  const passed = typeArgumentsOf(walk, type);
  return (
    passed.length > 0 &&
    passed.every(
      (argument) =>
        (argument.flags & ts.TypeFlags.TypeParameter) !== 0 && !isSignal(walk, argument),
    )
  );
}

const isWritten = (walk: Walk, node: ts.Node): boolean =>
  isOurs(walk.root, node) && !isSkipped(node);

function callableAndConstructSignatures(type: ts.Type): readonly ts.Signature[] {
  return [...type.getCallSignatures(), ...type.getConstructSignatures()];
}

function innerTypes(walk: Walk, name: string, type: ts.Type, at: ts.Node): readonly Inner[] {
  const { checker } = walk;
  const typeOf = (symbol: ts.Symbol): ts.Type => checker.getTypeOfSymbolAtLocation(symbol, at);
  const passed = isTypeReference(type) ? checker.getTypeArguments(type) : [];
  const signatures = callableAndConstructSignatures(type).filter((found) => {
    return found.declaration !== undefined && isWritten(walk, found.declaration);
  });
  const members = checker.getPropertiesOfType(type).filter((property) => {
    const declaration = property.valueDeclaration ?? property.declarations?.[0];
    return declaration !== undefined && isWritten(walk, declaration);
  });
  return [
    ...passed.map((argument): Inner => [name, argument]),
    ...signatures.flatMap((signature): readonly Inner[] => [
      ...signature.getParameters().map((taken): Inner => [`${name}(${taken.name})`, typeOf(taken)]),
      [name, signature.getReturnType()],
    ]),
    ...members.map((property): Inner => [`${name}.${property.name}`, typeOf(property)]),
  ];
}

function innerShown(walk: Walk, { place, type, lineage }: Shown, at: ts.Node): readonly Shown[] {
  const inner = type.isUnion()
    ? type.types.map((member): Inner => [place.name, member])
    : innerTypes(walk, place.name, type, at);
  return inner.map(([name, found]) => ({ place: { ...place, name }, type: found, lineage }));
}

function passedWithin(walk: Walk, whole: ts.Type): ReadonlySet<ts.Type> {
  const parts = new Set(typeArgumentsOf(walk, whole));
  for (const part of parts) {
    for (const inner of typeArgumentsOf(walk, part)) parts.add(inner);
  }
  return parts;
}

function spend(spent: Map<ts.Type, number>, origin: ts.Type | undefined): boolean {
  if (origin === undefined) return true;
  const used = spent.get(origin) ?? 0;
  if (used >= MAX_RECURSIVE_EXPANSIONS) return false;
  spent.set(origin, used + 1);
  return true;
}

function descend(
  walk: Walk,
  spent: Map<ts.Type, number>,
  lineage: Lineage,
  type: ts.Type,
): Lineage | undefined {
  const declared = type.aliasSymbol ?? type.getSymbol();
  const first = declared === undefined ? undefined : lineage.firsts.get(declared);
  const recurs = first !== undefined && !passedWithin(walk, first).has(type);
  const origin = lineage.origin ?? (recurs ? first : undefined);
  if (recurs && !spend(spent, origin)) return undefined;
  if (declared === undefined || first !== undefined) return { ...lineage, origin };
  return { origin, firsts: new Map([...lineage.firsts, [declared, type]]) };
}

function addInstantiated(walk: Walk, place: Place, at: ts.TypeNode): readonly ts.Node[] {
  const seen = new Set<ts.Type>();
  const spent = new Map<ts.Type, number>();
  const root: Lineage = { firsts: new Map(), origin: undefined };
  const queue: Shown[] = [{ place, type: walk.checker.getTypeFromTypeNode(at), lineage: root }];
  const calls: ts.Node[] = [];
  for (const next of queue) {
    const type = walk.checker.getNonNullableType(next.type);
    if (seen.has(type) || bindsNothing(walk, type)) continue;
    if (!type.isUnion()) {
      calls.push(
        ...addTypeSignatures(walk, next.place, callableAndConstructSignatures(type), undefined),
      );
    }
    const lineage = descend(walk, spent, next.lineage, type);
    if (lineage === undefined) continue;
    seen.add(type);
    queue.push(...innerShown(walk, { place: next.place, type, lineage }, at));
  }
  return calls;
}

function withInstantiated(walk: Walk, place: Place, node: ts.Node): Place {
  const generic = ts.isTypeReferenceNode(node) || ts.isExpressionWithTypeArguments(node);
  if (!generic || node.typeArguments === undefined) return place;
  const claimed = new Set([...place.claimed, ...addInstantiated(walk, place, node)]);
  return { ...place, claimed };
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
  if (isConstructorDeclaration(member)) return `${owner}.constructor`;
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

function referenceOf(node: ts.Node): ts.Node | undefined {
  if (ts.isTypeReferenceNode(node)) return node.typeName;
  if (ts.isExpressionWithTypeArguments(node)) return node.expression;
  if (ts.isTypeQueryNode(node)) return node.exprName;
  return ts.isImportTypeNode(node) ? node.qualifier : undefined;
}

function resolved(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Symbol {
  return (symbol.flags & ts.SymbolFlags.Alias) === 0 ? symbol : checker.getAliasedSymbol(symbol);
}

function isFirstVisit(walk: Walk, declaration: ts.Declaration, binding: Binding): boolean {
  const key = [binding.packageName, binding.subpath, binding.exportName].join(' ');
  const bindings = walk.visited.get(declaration) ?? new Set<string>();
  if (bindings.has(key)) return false;
  walk.visited.set(declaration, bindings.add(key));
  return true;
}

function reach(walk: Walk, place: Place, declaration: ts.Declaration): void {
  if (ts.isTypeParameterDeclaration(declaration) || ts.isParameter(declaration)) return;
  if (ts.isSourceFile(declaration) || walk.exported.has(declaration)) return;
  if (!isOurs(walk.root, declaration) || !isFirstVisit(walk, declaration, place.binding)) return;
  const name = nameOfDeclaration(declaration)?.getText() ?? place.name;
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

function visit(walk: Walk, shown: Place, node: ts.Node): void {
  if (isSkipped(node)) return;
  const place = withInstantiated(walk, shown, node);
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
    seen: new Set(),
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
