import ts from 'typescript';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from './lint-api-types.ts';
import {
  MAX_RECURSIVE_EXPANSIONS,
  MAX_RECURSIVE_TYPES,
  MAX_RESOLVED_ALIASES,
  addSite,
  addStop,
  compareText,
  holdsNoSignal,
  isOurs,
  isSignal,
  isSkipped,
  isUnbound,
  shapeOf,
  thenBy,
  withoutImplementations,
} from './lint-api-signals-sites.ts';
import type {
  Binding,
  Exported,
  Lineage,
  Place,
  Shown,
  SignatureSite,
  SiteShape,
  Walk,
  WalkStop,
} from './lint-api-signals-sites.ts';

export { MAX_RECURSIVE_EXPANSIONS } from './lint-api-signals-sites.ts';
export type { SignalParameter, SignatureSite, SiteShape } from './lint-api-signals-sites.ts';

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

function expansionsOf(open: boolean): Map<ts.Type, number> | undefined {
  return open ? undefined : new Map();
}

function spend(spent: Map<ts.Type, number> | undefined, origin: ts.Type | undefined): boolean {
  if (spent === undefined || origin === undefined) return true;
  const used = spent.get(origin) ?? 0;
  if (used >= MAX_RECURSIVE_EXPANSIONS) return false;
  spent.set(origin, used + 1);
  return true;
}

function descend(
  walk: Walk,
  spent: Map<ts.Type, number> | undefined,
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

function aliasedElementsOf(walk: Walk, type: ts.Type): readonly ts.Type[] {
  if (type.aliasTypeArguments === undefined || !isTypeReference(type)) return [];
  const { checker } = walk;
  const listed = checker.isTupleType(type) || checker.isArrayType(type);
  return listed ? checker.getTypeArguments(type) : [];
}

function startsOpen(walk: Walk, whole: ts.Type): boolean {
  const found = new Set([...typeArgumentsOf(walk, whole), ...aliasedElementsOf(walk, whole)]);
  let aliases = 0;
  for (const part of found) {
    const elements = aliasedElementsOf(walk, part);
    aliases += elements.length === 0 ? 0 : 1;
    if (aliases > MAX_RESOLVED_ALIASES) return false;
    for (const inner of [...typeArgumentsOf(walk, part), ...elements]) found.add(inner);
  }
  const parts = [...found];
  return (
    parts.some((part) => isUnbound(walk, part)) && parts.every((part) => holdsNoSignal(walk, part))
  );
}

function isOverBudget(walk: Walk, binding: Binding, { origin }: Lineage): boolean {
  return origin !== undefined && (walk.queued.get(binding) ?? 0) >= MAX_RECURSIVE_TYPES;
}

function charge(walk: Walk, binding: Binding, { origin }: Lineage, count: number): void {
  if (origin === undefined) return;
  walk.queued.set(binding, (walk.queued.get(binding) ?? 0) + count);
}

function addInstantiated(walk: Walk, place: Place, at: ts.TypeNode): readonly ts.Node[] {
  const seen = new Set<ts.Type>();
  const root: Lineage = { firsts: new Map(), origin: undefined };
  const first = walk.checker.getTypeFromTypeNode(at);
  const open = startsOpen(walk, first);
  const spent = expansionsOf(open);
  const queue: Shown[] = [{ place, type: first, lineage: root }];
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
    if (open && lineage?.origin !== undefined) continue;
    if (lineage === undefined || isOverBudget(walk, place.binding, lineage)) {
      addStop(walk, place.binding, at);
      continue;
    }
    seen.add(type);
    const inner = innerShown(walk, { place: next.place, type, lineage }, at);
    charge(walk, place.binding, lineage, inner.length);
    queue.push(...inner);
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

interface Walked {
  readonly sites: readonly SignatureSite[];
  readonly stops: readonly WalkStop[];
}

function walkSignatures(api: PublicApi): Walked {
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
    queued: new Map(),
    stops: new Map(),
  };
  for (const { binding, declarations } of exports) {
    const place: Place = { binding, name: binding.exportName, claimed: new Set() };
    const ours = declarations.filter((node) => isOurs(root, node));
    for (const declaration of withoutImplementations(ours)) visit(walk, place, declaration);
  }
  const sites = walk.sites.toSorted((left, right) =>
    thenBy(compareText(left.file, right.file), () =>
      thenBy(left.line - right.line, () => compareText(left.name, right.name)),
    ),
  );
  return { sites, stops: [...walk.stops.values()] };
}

export function publicSignatureSites(api: PublicApi): readonly SignatureSite[] {
  return walkSignatures(api).sites;
}

export const SIGNAL_WALK_STOPPED =
  'exposes a type that grows each time it refers to itself, so the signal check stopped before it read every member: make its type arguments stop growing (PC-102)';

export function signalRule(
  id: string,
  findingsOf: (site: SignatureSite) => readonly ApiFinding[],
): ApiRule {
  const stopped = (stop: WalkStop): ApiFinding => ({
    rule: id,
    name: stop.exportName,
    message: SIGNAL_WALK_STOPPED,
    ...stop,
  });
  return {
    id,
    check: (api) => {
      const { sites, stops } = walkSignatures(api);
      return [...sites.flatMap(findingsOf), ...stops.map(stopped)];
    },
  };
}
