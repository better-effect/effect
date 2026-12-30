import ts from 'typescript';
import { isHidden, isValueExport, relativeFile } from '../lint-api-symbols.ts';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from '../lint-api-types.ts';

export const BOOLEAN_IS_PREFIX_RULE = 'boolean-is-prefix';

export const IS_PREFIX = Object.freeze(/^is[A-Z]/);

export const PROPERTY_KINDS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.ShorthandPropertyAssignment,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
]);

const PREFIX_LENGTH = 'is'.length;
const DEPENDENCY_SEGMENT = '/node_modules/';
const CAPITAL_RUN = Object.freeze(/^[A-Z]+/);
const LOWERCASE_LETTER = Object.freeze(/^[a-z]/);

type Binding = Pick<ApiFinding, 'packageName' | 'subpath' | 'exportName'>;

export interface PublicProperty extends Pick<ApiFinding, 'packageName' | 'subpath' | 'exportName'> {
  readonly name: string;
  readonly file: string;
  readonly line: number;
}

interface Found extends PublicProperty {
  readonly member: string;
}

interface Exported extends Pick<ApiFinding, 'packageName' | 'subpath'> {
  readonly name: string;
  readonly target: ts.Symbol;
  readonly value: boolean;
}

interface Walk {
  readonly api: PublicApi;
  readonly checker: ts.TypeChecker;
  readonly binding: Binding;
  readonly owned: ReadonlySet<ts.Symbol>;
  readonly seen: Set<ts.Type>;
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

function ownerTypes(checker: ts.TypeChecker, { target, value }: Exported): readonly ts.Type[] {
  const { Class, Interface, TypeAlias, Variable } = ts.SymbolFlags;
  const is = (flags: ts.SymbolFlags): boolean => (target.flags & flags) !== 0;
  return [
    ...(is(Class | Interface | TypeAlias) ? [checker.getDeclaredTypeOfSymbol(target)] : []),
    ...(value && is(Class | Variable)
      ? [checker.getNonNullableType(checker.getTypeOfSymbol(target))]
      : []),
  ];
}

function partsOf(type: ts.Type): readonly ts.Type[] {
  if (type.isUnionOrIntersection()) return type.types.flatMap(partsOf);
  return (type.flags & ts.TypeFlags.Object) === 0 ? [] : [type];
}

function propertyDeclaration(program: ts.Program, member: ts.Symbol): ts.Declaration | undefined {
  const declaration = member.declarations?.find((one) => PROPERTY_KINDS.has(one.kind));
  if (declaration === undefined || isHidden(declaration)) return undefined;
  const source = declaration.getSourceFile();
  const name = ts.getNameOfDeclaration(declaration);
  const hashed = name !== undefined && ts.isPrivateIdentifier(name);
  const foreign =
    program.isSourceFileDefaultLibrary(source) || source.fileName.includes(DEPENDENCY_SEGMENT);
  return hashed || foreign ? undefined : declaration;
}

function isBoolean(type: ts.Type): boolean {
  const parts = (type.isUnion() ? type.types : [type]).filter(
    (part) => (part.flags & ts.TypeFlags.Undefined) === 0,
  );
  return parts.length > 0 && parts.every((part) => (part.flags & ts.TypeFlags.BooleanLike) !== 0);
}

function nestedOwner(walk: Walk, type: ts.Type): ts.Type | undefined {
  const inner = walk.checker.getNonNullableType(type);
  if ((inner.flags & ts.TypeFlags.Object) === 0 || inner.getCallSignatures().length > 0) {
    return undefined;
  }
  const named = inner.aliasSymbol ?? inner.getSymbol();
  return named !== undefined && walk.owned.has(named) ? undefined : inner;
}

function recordOf(walk: Walk, declaration: ts.Declaration, member: string, name: string): Found {
  const source = declaration.getSourceFile();
  const start = (ts.getNameOfDeclaration(declaration) ?? declaration).getStart(source);
  return {
    ...walk.binding,
    name,
    member,
    file: relativeFile(walk.api.root, source.fileName),
    line: source.getLineAndCharacterOfPosition(start).line + 1,
  };
}

function foundIn(walk: Walk, member: ts.Symbol, path: string): readonly Found[] {
  const declaration = propertyDeclaration(walk.api.program, member);
  if (declaration === undefined) return [];
  const type = walk.checker.getTypeOfSymbol(member);
  const name = `${path}.${member.name}`;
  const own = isBoolean(type) ? [recordOf(walk, declaration, member.name, name)] : [];
  const inner = nestedOwner(walk, type);
  return [...own, ...(inner === undefined ? [] : propertiesOf(walk, inner, name))];
}

function propertiesOf(walk: Walk, owner: ts.Type, path: string): readonly Found[] {
  return partsOf(owner).flatMap((part) => {
    if (walk.seen.has(part)) return [];
    walk.seen.add(part);
    return walk.checker.getPropertiesOfType(part).flatMap((member) => foundIn(walk, member, path));
  });
}

function uniqueOf(found: readonly Found[]): readonly Found[] {
  const keys = new Set<string>();
  return found.filter(({ name, file, line }) => {
    const key = `${name}\n${file}\n${String(line)}`;
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}

function foundOf(api: PublicApi): readonly Found[] {
  const checker = api.program.getTypeChecker();
  return api.entries.flatMap((entry) => {
    const exported = exportsOf(api, entry);
    const owned = new Set(exported.map(({ target }) => target));
    return exported.flatMap((one) => {
      const { packageName, subpath, name } = one;
      const binding = { packageName, subpath, exportName: name };
      const walk = { api, checker, binding, owned, seen: new Set<ts.Type>() };
      return uniqueOf(ownerTypes(checker, one).flatMap((type) => propertiesOf(walk, type, name)));
    });
  });
}

export function booleanProperties(api: PublicApi): readonly PublicProperty[] {
  return foundOf(api).map(({ packageName, subpath, exportName, name, file, line }) => ({
    packageName,
    subpath,
    exportName,
    name,
    file,
    line,
  }));
}

function withoutIsPrefix(member: string): string {
  const rest = member.slice(PREFIX_LENGTH);
  const run = CAPITAL_RUN.exec(rest)?.[0] ?? '';
  const startsWord = run.length > 1 && LOWERCASE_LETTER.test(rest.slice(run.length));
  const kept = startsWord ? run.length - 1 : run.length;
  return `${rest.slice(0, kept).toLowerCase()}${rest.slice(kept)}`;
}

function messageFor(member: string): string {
  return `is a boolean property with an "is" prefix: write ${withoutIsPrefix(member)} instead, or another word for the state (PC-062)`;
}

function check(api: PublicApi): readonly ApiFinding[] {
  return foundOf(api)
    .filter(({ member }) => IS_PREFIX.test(member))
    .map(({ member, packageName, subpath, exportName, name, file, line }) => ({
      rule: BOOLEAN_IS_PREFIX_RULE,
      packageName,
      subpath,
      exportName,
      file,
      line,
      name,
      message: messageFor(member),
    }));
}

export const booleanIsPrefix: ApiRule = Object.freeze({ id: BOOLEAN_IS_PREFIX_RULE, check });
