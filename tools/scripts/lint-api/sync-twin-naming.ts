import ts from 'typescript';
import {
  forEachChildOf,
  isClassLike,
  isInterfaceDeclaration,
  isParameter,
  isPrivateIdentifier,
  isPropertyDeclaration,
  isTypeReferenceNode,
  nameOfDeclaration,
} from '../airlocks/ts-nodes.ts';
import { isHidden, isValueExport, relativeFile } from '../lint-api-symbols.ts';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from '../lint-api.ts';

export const SYNC_TWIN_NAMING_RULE = 'sync-twin-naming';

export const SYNC_SUFFIX: RegExp = /.Sync$/;

export const TRY_PREFIX: RegExp = /^try[A-Z0-9]/;

const SYNC_ENDING = 'Sync';
const TRY = 'try';
const DEPENDENCY_SEGMENT = '/node_modules/';
const WAITING_TRY_MESSAGE =
  'starts with "try" but returns a promise: a try twin returns at once with false or undefined; return the result now, or drop the try prefix if the call must wait (PC-031, PC-027)';

type Binding = Pick<ApiFinding, 'packageName' | 'subpath' | 'exportName'>;

export interface PublicCallable extends Binding {
  readonly name: string;
  readonly member: string;
  readonly file: string;
  readonly line: number;
  readonly signatures: readonly ts.Signature[];
}

interface Found {
  readonly declaration: ts.Declaration;
  readonly callable: PublicCallable;
}

interface Exported extends Pick<ApiFinding, 'packageName' | 'subpath'> {
  readonly name: string;
  readonly target: ts.Symbol;
  readonly value: boolean;
}

type Identity = ts.Symbol | ts.Declaration;

interface Path {
  readonly types: ReadonlySet<ts.Type>;
  readonly entered: ReadonlySet<Identity>;
  readonly arguments: ReadonlySet<ts.Type>;
}

interface Entry {
  readonly type: ts.Type;
  readonly declaration?: ts.Declaration;
}

interface Level {
  readonly type: ts.Type;
  readonly prefix: string;
  readonly binding: Binding;
}

interface Step {
  readonly holder: ts.Type;
  readonly declaration: ts.Declaration;
  readonly inner: ts.Type;
}

function declarationOf(symbol: ts.Symbol): ts.Declaration | undefined {
  return symbol.valueDeclaration ?? symbol.declarations?.[0];
}

function placeOf(root: string, declaration: ts.Declaration): Pick<PublicCallable, 'file' | 'line'> {
  const source = declaration.getSourceFile();
  const start = (nameOfDeclaration(declaration) ?? declaration).getStart(source);
  return {
    file: relativeFile(root, source.fileName),
    line: source.getLineAndCharacterOfPosition(start).line + 1,
  };
}

function callableOf(
  api: PublicApi,
  symbol: ts.Symbol,
  named: Binding & Pick<PublicCallable, 'name' | 'member'>,
): readonly Found[] {
  const checker = api.program.getTypeChecker();
  const declaration = declarationOf(symbol);
  const signatures = checker
    .getNonNullableType(checker.getTypeOfSymbol(symbol))
    .getCallSignatures();
  if (declaration === undefined || signatures.length === 0) return [];
  const callable = { ...named, ...placeOf(api.root, declaration), signatures };
  return [{ declaration, callable }];
}

function isPublicMember(program: ts.Program, member: ts.Symbol): boolean {
  const declaration = declarationOf(member);
  if (declaration === undefined || isHidden(declaration)) return false;
  const source = declaration.getSourceFile();
  if (program.isSourceFileDefaultLibrary(source)) return false;
  const name = nameOfDeclaration(declaration);
  const hashed = name !== undefined && isPrivateIdentifier(name);
  return !hashed && !source.fileName.includes(DEPENDENCY_SEGMENT);
}

function memberTypes(checker: ts.TypeChecker, { target, value }: Exported): readonly ts.Type[] {
  const { Class, Interface, TypeAlias, Variable } = ts.SymbolFlags;
  const is = (flags: ts.SymbolFlags): boolean => (target.flags & flags) !== 0;
  return [
    ...(is(Class | Interface | TypeAlias) ? [checker.getDeclaredTypeOfSymbol(target)] : []),
    ...(value && is(Class | Variable)
      ? [checker.getNonNullableType(checker.getTypeOfSymbol(target))]
      : []),
  ];
}

function isReference(type: ts.Type): type is ts.TypeReference {
  return (type.flags & ts.TypeFlags.Object) !== 0 && 'target' in type && type.target !== undefined;
}

function argumentsOf(checker: ts.TypeChecker, type: ts.Type): readonly ts.Type[] {
  const written = isReference(type) ? checker.getTypeArguments(type) : [];
  return [...written, ...(type.aliasTypeArguments ?? [])].map((argument) =>
    checker.getNonNullableType(argument),
  );
}

function namesOf(type: ts.Type): readonly ts.Symbol[] {
  return [type.aliasSymbol, type.getSymbol()].filter((symbol) => symbol !== undefined);
}

function entered(checker: ts.TypeChecker, path: Path | undefined, entry: Entry): Path {
  const { type, declaration } = entry;
  const through = declaration === undefined ? [] : [declaration];
  return {
    types: new Set([...(path?.types ?? []), type]),
    entered: new Set([...(path?.entered ?? []), ...namesOf(type), ...through]),
    arguments: new Set([...(path?.arguments ?? []), ...argumentsOf(checker, type)]),
  };
}

function symbolOf(checker: ts.TypeChecker, name: ts.EntityName): ts.Symbol | undefined {
  const symbol = checker.getSymbolAtLocation(name);
  if (symbol === undefined || (symbol.flags & ts.SymbolFlags.Alias) === 0) return symbol;
  return checker.getAliasedSymbol(symbol);
}

function isParameterName(checker: ts.TypeChecker, node: ts.TypeNode): boolean {
  if (!isTypeReferenceNode(node)) return false;
  const flags = symbolOf(checker, node.typeName)?.flags ?? 0;
  return (flags & ts.SymbolFlags.TypeParameter) !== 0;
}

function mentionsParameter(checker: ts.TypeChecker, node: ts.Node): boolean {
  if (node.kind === ts.SyntaxKind.ThisType || ts.isTypeQueryNode(node)) return true;
  if (ts.isTypeNode(node) && isParameterName(checker, node)) return true;
  return forEachChildOf(node, (child) => mentionsParameter(checker, child) || undefined) === true;
}

function parameterCount(symbol: ts.Symbol): number {
  const counts = (symbol.declarations ?? []).map((declaration) =>
    isClassLike(declaration) || isInterfaceDeclaration(declaration)
      ? (declaration.typeParameters?.length ?? 0)
      : 0,
  );
  return Math.max(0, ...counts);
}

function takesAll(checker: ts.TypeChecker, node: ts.TypeReferenceNode): boolean {
  const symbol = symbolOf(checker, node.typeName);
  if (symbol === undefined) return false;
  if ((symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface)) === 0) return false;
  return (node.typeArguments?.length ?? 0) === parameterCount(symbol);
}

function isHandedOn(checker: ts.TypeChecker, node: ts.TypeNode): boolean {
  return isParameterName(checker, node) || !mentionsParameter(checker, node);
}

function passesOn(checker: ts.TypeChecker, node: ts.TypeNode): boolean {
  if (node.kind === ts.SyntaxKind.ThisType || isHandedOn(checker, node)) return true;
  if (ts.isUnionTypeNode(node)) return node.types.every((form) => passesOn(checker, form));
  if (!isTypeReferenceNode(node) || !takesAll(checker, node)) return false;
  return (node.typeArguments ?? []).every((argument) => isHandedOn(checker, argument));
}

function annotationOf(declaration: ts.Declaration): ts.TypeNode | undefined {
  const annotated =
    ts.isPropertySignature(declaration) ||
    isPropertyDeclaration(declaration) ||
    ts.isGetAccessorDeclaration(declaration) ||
    isParameter(declaration);
  return annotated ? declaration.type : undefined;
}

function isOwnMember({ holder, declaration }: Step): boolean {
  const owner = isParameter(declaration) ? declaration.parent.parent : declaration.parent;
  return holder.getSymbol()?.declarations?.some((one) => one === owner) ?? false;
}

function isBounded(checker: ts.TypeChecker, step: Step, written: ts.Type): boolean {
  const annotation = annotationOf(step.declaration);
  if (annotation === undefined || !mentionsParameter(checker, annotation)) {
    return step.inner === written;
  }
  return isOwnMember(step) && passesOn(checker, annotation);
}

function expandsAgain(checker: ts.TypeChecker, path: Path, step: Step): boolean {
  const written = checker.getNonNullableType(checker.getTypeAtLocation(step.declaration));
  const again = [step.declaration, ...namesOf(written)].some((one) => path.entered.has(one));
  return again && !path.arguments.has(step.inner) && !isBounded(checker, step, written);
}

function membersFound(api: PublicApi, level: Level, path: Path): readonly Found[] {
  const checker = api.program.getTypeChecker();
  return checker.getPropertiesOfType(level.type).flatMap((member) => {
    const declaration = declarationOf(member);
    if (declaration === undefined || !isPublicMember(api.program, member)) return [];
    const prefix = `${level.prefix}.${member.name}`;
    const named = { ...level.binding, name: prefix, member: member.name };
    const callable = callableOf(api, member, named);
    if (callable.length > 0) return callable;
    const inner = checker.getNonNullableType(checker.getTypeOfSymbol(member));
    const step = { holder: level.type, declaration, inner };
    if (path.types.has(inner) || expandsAgain(checker, path, step)) return [];
    const deeper = entered(checker, path, { type: inner, declaration });
    return membersFound(api, { ...level, type: inner, prefix }, deeper);
  });
}

function isOwnCallable({ target, value }: Exported): boolean {
  const { Function: Func, Variable } = ts.SymbolFlags;
  return value && (target.flags & (Func | Variable)) !== 0;
}

function ownCallablesOf(api: PublicApi, exported: Exported): readonly Found[] {
  if (!isOwnCallable(exported)) return [];
  const { name, target, packageName, subpath } = exported;
  return callableOf(api, target, { packageName, subpath, exportName: name, name, member: name });
}

function callablesOf(api: PublicApi, exported: Exported): readonly Found[] {
  const checker = api.program.getTypeChecker();
  const { name, packageName, subpath } = exported;
  const binding = { packageName, subpath, exportName: name };
  const members = memberTypes(checker, exported).flatMap((type) =>
    membersFound(api, { type, prefix: name, binding }, entered(checker, undefined, { type })),
  );
  return [...ownCallablesOf(api, exported), ...members];
}

function exportsOf(api: PublicApi, entry: ApiEntry): readonly Exported[] {
  const checker = api.program.getTypeChecker();
  const source = api.program.getSourceFile(entry.file);
  const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) return [];
  return checker.getExportsOfModule(moduleSymbol).map((exported) => ({
    packageName: entry.packageName,
    subpath: entry.subpath,
    name: exported.name,
    target:
      (exported.flags & ts.SymbolFlags.Alias) === 0 ? exported : checker.getAliasedSymbol(exported),
    value: isValueExport(checker, moduleSymbol, exported.name),
  }));
}

function listedOnce(
  found: readonly Found[],
  listed: Map<ts.Declaration, Set<string>>,
): readonly PublicCallable[] {
  return found.flatMap(({ declaration, callable }) => {
    const { packageName, exportName, name } = callable;
    const binding = JSON.stringify([packageName, exportName, name]);
    const bindings = listed.get(declaration) ?? new Set<string>();
    if (bindings.has(binding)) return [];
    listed.set(declaration, bindings.add(binding));
    return [callable];
  });
}

export function publicCallables(api: PublicApi): readonly PublicCallable[] {
  const exported = api.entries.flatMap((entry) => exportsOf(api, entry));
  const declarationsByTarget = new Map<ts.Symbol, Map<ts.Declaration, Set<string>>>();
  return exported.flatMap((one) => {
    const listed = declarationsByTarget.get(one.target) ?? new Map<ts.Declaration, Set<string>>();
    declarationsByTarget.set(one.target, listed);
    return listedOnce(callablesOf(api, one), listed);
  });
}

function unionMembers(type: ts.Type): readonly ts.Type[] {
  return type.isUnion() ? type.types : [type];
}

function isThenable(checker: ts.TypeChecker, type: ts.Type): boolean {
  return unionMembers(type).some((member) => {
    const then = checker.getPropertyOfType(member, 'then');
    if (then === undefined) return false;
    return unionMembers(checker.getTypeOfSymbol(then)).some(
      (form) => form.getCallSignatures().length > 0,
    );
  });
}

function suffixMessage(member: string): string {
  const stem = member.slice(0, -SYNC_ENDING.length);
  const twin = TRY_PREFIX.test(stem)
    ? stem
    : `${TRY}${stem.slice(0, 1).toUpperCase()}${stem.slice(1)}`;
  return `ends in "${SYNC_ENDING}": a twin that returns at once is named with the try prefix (${twin}), and there is no blocking twin (PC-031)`;
}

function returnsThenable(checker: ts.TypeChecker, callable: PublicCallable): boolean {
  return callable.signatures.some((signature) =>
    isThenable(checker, checker.getReturnTypeOfSignature(signature)),
  );
}

function breachOf(checker: ts.TypeChecker, callable: PublicCallable): string | undefined {
  if (SYNC_SUFFIX.test(callable.member)) return suffixMessage(callable.member);
  const waits = TRY_PREFIX.test(callable.member) && returnsThenable(checker, callable);
  return waits ? WAITING_TRY_MESSAGE : undefined;
}

function exportedCallables(api: PublicApi): readonly PublicCallable[] {
  return api.entries
    .flatMap((entry) => exportsOf(api, entry))
    .flatMap((one) => ownCallablesOf(api, one).map(({ callable }) => callable));
}

function isSameCallable(one: PublicCallable, other: PublicCallable): boolean {
  const { packageName, exportName, file, line } = other;
  const same = one.packageName === packageName && one.exportName === exportName;
  return same && one.file === file && one.line === line;
}

function entryWithoutBase(
  exported: readonly PublicCallable[],
  twin: PublicCallable,
): string | undefined {
  const base = twin.exportName.slice(0, -SYNC_ENDING.length);
  const withBase = new Set(
    exported
      .filter((one) => one.packageName === twin.packageName && one.exportName === base)
      .map(({ subpath }) => subpath),
  );
  const twinAt = exported.filter((one) => isSameCallable(one, twin)).map(({ subpath }) => subpath);
  return twinAt.find((subpath) => !withBase.has(subpath));
}

function reportedEntry(
  checker: ts.TypeChecker,
  exported: readonly PublicCallable[],
  callable: PublicCallable,
): string | undefined {
  const top = callable.name === callable.exportName && SYNC_SUFFIX.test(callable.name);
  if (!top || returnsThenable(checker, callable)) return callable.subpath;
  return entryWithoutBase(exported, callable);
}

function check(api: PublicApi): readonly ApiFinding[] {
  const checker = api.program.getTypeChecker();
  const exported = exportedCallables(api);
  return publicCallables(api).flatMap((callable) => {
    const message = breachOf(checker, callable);
    const subpath = reportedEntry(checker, exported, callable);
    if (message === undefined || subpath === undefined) return [];
    const { packageName, exportName, name, file, line } = callable;
    const binding = { packageName, subpath, exportName };
    return [{ rule: SYNC_TWIN_NAMING_RULE, ...binding, file, line, name, message }];
  });
}

export const syncTwinNaming: ApiRule = { id: SYNC_TWIN_NAMING_RULE, check };
