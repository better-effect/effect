// `lint:api/sync-twin-naming` (PC-031, PC-027): a twin that returns at once is named with the `try` prefix,
// never with a `Sync` suffix, and a `try` name does not return a promise.
import ts from 'typescript';
import { isHidden, isValueExport, relativeFile } from '../lint-api-symbols.ts';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from '../lint-api.ts';

/** The id of the rule. */
export const SYNC_TWIN_NAMING_RULE = 'sync-twin-naming';

/** A name that ends in `Sync` after at least one other character. */
export const SYNC_SUFFIX: RegExp = /.Sync$/;

/** A name with the `try` prefix: `try`, then a capital or a digit. */
export const TRY_PREFIX: RegExp = /^try[A-Z0-9]/;

const SYNC_ENDING = 'Sync';
const TRY = 'try';
const DEPENDENCY_SEGMENT = '/node_modules/';
const WAITING_TRY_MESSAGE =
  'starts with "try" but returns a promise: a try twin returns at once with false or undefined; return the result now, or drop the try prefix if the call must wait (PC-031, PC-027)';

/** One name under which a consumer can call something. */
export interface PublicCallable {
  /** The public name: an export, or `<export>.<member>`. */
  readonly name: string;
  /** The declared name of the member, or of the export itself; it may hold a dot. */
  readonly member: string;
  readonly file: string;
  readonly line: number;
  readonly signatures: readonly ts.Signature[];
}

/** A callable and the declaration behind it: one pair of declaration and name is listed once. */
interface Found {
  readonly declaration: ts.Declaration;
  readonly callable: PublicCallable;
}

/** One export of an entry, followed to its target. */
interface Exported {
  readonly name: string;
  readonly target: ts.Symbol;
  /** False when a consumer gets a type only. */
  readonly value: boolean;
}

function declarationOf(symbol: ts.Symbol): ts.Declaration | undefined {
  return symbol.valueDeclaration ?? symbol.declarations?.[0];
}

function placeOf(root: string, declaration: ts.Declaration): Pick<PublicCallable, 'file' | 'line'> {
  const source = declaration.getSourceFile();
  const start = (ts.getNameOfDeclaration(declaration) ?? declaration).getStart(source);
  return {
    file: relativeFile(root, source.fileName),
    line: source.getLineAndCharacterOfPosition(start).line + 1,
  };
}

/** The symbol as a callable, or nothing when its type, `null` and `undefined` aside, cannot be called. */
function callableOf(
  api: PublicApi,
  symbol: ts.Symbol,
  name: string,
  member: string,
): readonly Found[] {
  const checker = api.program.getTypeChecker();
  const declaration = declarationOf(symbol);
  const signatures = checker
    .getNonNullableType(checker.getTypeOfSymbol(symbol))
    .getCallSignatures();
  if (declaration === undefined || signatures.length === 0) return [];
  const callable = { name, member, ...placeOf(api.root, declaration), signatures };
  return [{ declaration, callable }];
}

/** A member we wrote ourselves and a consumer can reach. */
function isPublicMember(program: ts.Program, member: ts.Symbol): boolean {
  const declaration = declarationOf(member);
  if (declaration === undefined || isHidden(declaration)) return false;
  const source = declaration.getSourceFile();
  if (program.isSourceFileDefaultLibrary(source)) return false;
  const name = ts.getNameOfDeclaration(declaration);
  const hashed = name !== undefined && ts.isPrivateIdentifier(name);
  return !hashed && !source.fileName.includes(DEPENDENCY_SEGMENT);
}

/** The types whose properties are members of the export: instances, public statics and object members. */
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

function callablesOf(api: PublicApi, exported: Exported): readonly Found[] {
  const checker = api.program.getTypeChecker();
  const { name, target, value } = exported;
  const { Function: Func, Variable } = ts.SymbolFlags;
  const own = value && (target.flags & (Func | Variable)) !== 0;
  const members = memberTypes(checker, exported)
    .flatMap((type) => checker.getPropertiesOfType(type))
    .filter((member) => isPublicMember(api.program, member))
    .flatMap((member) => callableOf(api, member, `${name}.${member.name}`, member.name));
  return [...(own ? callableOf(api, target, name, name) : []), ...members];
}

function exportsOf(api: PublicApi, entry: ApiEntry): readonly Exported[] {
  const checker = api.program.getTypeChecker();
  const source = api.program.getSourceFile(entry.file);
  const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) return [];
  return checker.getExportsOfModule(moduleSymbol).map((exported) => ({
    name: exported.name,
    target:
      (exported.flags & ts.SymbolFlags.Alias) === 0 ? exported : checker.getAliasedSymbol(exported),
    value: isValueExport(checker, moduleSymbol, exported.name),
  }));
}

function listedOnce(found: readonly Found[]): readonly PublicCallable[] {
  const listed = new Map<ts.Declaration, Set<string>>();
  return found.flatMap(({ declaration, callable }) => {
    const names = listed.get(declaration) ?? new Set<string>();
    if (names.has(callable.name)) return [];
    listed.set(declaration, names.add(callable.name));
    return [callable];
  });
}

/** Every public name of a callable: exports, instance members and static members, once each. */
export function publicCallables(api: PublicApi): readonly PublicCallable[] {
  const exported = api.entries.flatMap((entry) => exportsOf(api, entry));
  return listedOnce(exported.flatMap((one) => callablesOf(api, one)));
}

function unionMembers(type: ts.Type): readonly ts.Type[] {
  return type.isUnion() ? type.types : [type];
}

/** True when the type, or a member of its union, has a `then` that may be called. */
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

/** What is wrong with the name of the callable, if anything. */
function breachOf(checker: ts.TypeChecker, callable: PublicCallable): string | undefined {
  if (SYNC_SUFFIX.test(callable.member)) return suffixMessage(callable.member);
  const waits = TRY_PREFIX.test(callable.member) && returnsThenable(checker, callable);
  return waits ? WAITING_TRY_MESSAGE : undefined;
}

function check(api: PublicApi): readonly ApiFinding[] {
  const checker = api.program.getTypeChecker();
  return publicCallables(api).flatMap((callable) => {
    const message = breachOf(checker, callable);
    if (message === undefined) return [];
    const { name, file, line } = callable;
    return [{ rule: SYNC_TWIN_NAMING_RULE, file, line, name, message }];
  });
}

/** The rule. */
export const syncTwinNaming: ApiRule = { id: SYNC_TWIN_NAMING_RULE, check };
