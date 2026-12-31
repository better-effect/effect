import ts from 'typescript';
import { isOwnDeclaration, isPublicDeclaration, publicMembers } from '../lint-api-members.ts';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api-types.ts';
import { publicEntryExports, relativeFile } from '../lint-api-symbols.ts';
import type { PublicEntryExport } from '../lint-api-symbols.ts';
import { publicRoots, writtenType } from './bytes-walk.ts';

export const NO_DATE_OBJECT_RULE = 'no-date-object';

export const DATE_TYPE_NAME = 'Date';

export const DATE_OBJECT_MESSAGE =
  'a timestamp in the public API is an epoch-millisecond number (DL-58 C3): use number, for example from Date.now(), and convert at the edge';

export const UNRESOLVED_TYPE_MESSAGE =
  'the check cannot read it; fix the import or the name so lint:api sees the type';

const PROPERTY_HEAD = 'property';

const PARAMETER_HEAD = 'parameter ';

const RETURN_HEAD = 'return type';

export interface TypePosition {
  readonly name: string;
  readonly label: string;
  readonly file: string;
  readonly line: number;
  readonly type: ts.Type;
  readonly written: ts.TypeNode | undefined;
}

export interface LocatedPosition extends TypePosition {
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
}

interface Owner {
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
}

interface Draft {
  readonly name: string;
  readonly type: ts.Type;
  readonly declaration: ts.Declaration | undefined;
  readonly written: ts.TypeNode | undefined;
}

interface Context {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly exported: ReadonlySet<ts.Symbol>;
}

type Found = Map<string, readonly string[]>;

function placeOf(
  api: PublicApi,
  declaration: ts.Declaration | undefined,
): Pick<TypePosition, 'file' | 'line'> {
  if (declaration === undefined) return { file: '', line: 0 };
  const source = declaration.getSourceFile();
  const start = (ts.getNameOfDeclaration(declaration) ?? declaration).getStart(source);
  return {
    file: relativeFile(api.root, source.fileName),
    line: source.getLineAndCharacterOfPosition(start).line + 1,
  };
}

function positionOf(api: PublicApi, owner: Owner, draft: Draft, label: string): LocatedPosition {
  return {
    ...owner,
    name: draft.name,
    label,
    ...placeOf(api, draft.declaration),
    type: draft.type,
    written: draft.written,
  };
}

function declarationOf(signature: ts.Signature): ts.Declaration | undefined {
  return signature.getDeclaration();
}

function signaturePositions(
  api: PublicApi,
  owner: Owner,
  name: string,
  signature: ts.Signature,
  fallback: ts.Declaration | undefined,
): readonly LocatedPosition[] {
  const checker = api.program.getTypeChecker();
  const parameters = signature.getParameters().map((parameter) =>
    positionOf(
      api,
      owner,
      {
        name,
        type: checker.getTypeOfSymbol(parameter),
        declaration: parameter.valueDeclaration ?? fallback,
        written: writtenType(parameter.valueDeclaration),
      },
      `${PARAMETER_HEAD}"${parameter.getName()}"`,
    ),
  );
  const declared = declarationOf(signature);
  const returned = positionOf(
    api,
    owner,
    {
      name,
      type: signature.getReturnType(),
      declaration: declared ?? fallback,
      written: writtenType(declared),
    },
    RETURN_HEAD,
  );
  return [...parameters, returned];
}

function valuePositions(
  api: PublicApi,
  owner: Owner,
  name: string,
  type: ts.Type,
  fallback: ts.Declaration | undefined,
): readonly LocatedPosition[] {
  const calls = type
    .getCallSignatures()
    .flatMap((signature) => signaturePositions(api, owner, name, signature, fallback));
  const constructs = type
    .getConstructSignatures()
    .flatMap((signature) =>
      signaturePositions(api, owner, `${name}.constructor`, signature, fallback),
    );
  return [...calls, ...constructs];
}

function memberPositions(
  api: PublicApi,
  owner: Owner,
  name: string,
  type: ts.Type,
  declaration: ts.Declaration,
): readonly LocatedPosition[] {
  const signatures = type.getCallSignatures();
  if (signatures.length > 0) {
    return signatures.flatMap((signature) =>
      signaturePositions(api, owner, name, signature, declaration),
    );
  }
  return [
    positionOf(api, owner, { name, type, declaration, written: writtenType(declaration) }, ''),
  ];
}

function exportPositions(
  { entry, exported }: PublicEntryExport,
  api: PublicApi,
): readonly LocatedPosition[] {
  const checker = api.program.getTypeChecker();
  const owner: Owner = {
    packageName: entry.packageName,
    subpath: entry.subpath,
    exportName: exported.name,
  };
  const declaration = exported.target.valueDeclaration ?? exported.target.declarations?.[0];
  const values =
    (exported.target.flags & ts.SymbolFlags.Value) === 0
      ? []
      : valuePositions(
          api,
          owner,
          exported.name,
          checker.getTypeOfSymbol(exported.target),
          declaration,
        );
  const members = publicMembers(api, exported).flatMap((member) =>
    memberPositions(
      api,
      owner,
      `${exported.name}.${member.member}`,
      checker.getTypeOfSymbol(member.symbol),
      member.declaration,
    ),
  );
  return [...values, ...members];
}

export function publicTypePositions(api: PublicApi): readonly LocatedPosition[] {
  return publicEntryExports(api.program, api.entries).flatMap((item) => exportPositions(item, api));
}

function contextOf(api: PublicApi): Context {
  return {
    program: api.program,
    checker: api.program.getTypeChecker(),
    exported: new Set(publicRoots(api).map((root) => root.target)),
  };
}

function isObjectType(type: ts.Type): type is ts.ObjectType {
  return (type.flags & ts.TypeFlags.Object) !== 0;
}

function isReference(type: ts.Type): type is ts.TypeReference {
  return isObjectType(type) && (type.objectFlags & ts.ObjectFlags.Reference) !== 0;
}

function isGenericInstance(type: ts.TypeReference): boolean {
  return (type.target.typeParameters?.length ?? 0) > 0;
}

function isPlatformDate(context: Context, type: ts.Type): boolean {
  const symbol = type.getSymbol();
  if (symbol?.getName() !== DATE_TYPE_NAME) return false;
  return (symbol.declarations ?? []).some((declaration) =>
    context.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
  );
}

function isTargetOfExport(context: Context, type: ts.Type): boolean {
  const symbol = type.getSymbol();
  const alias = type.aliasSymbol;
  return (
    (symbol !== undefined && context.exported.has(symbol)) ||
    (alias !== undefined && context.exported.has(alias))
  );
}

function isOwnSymbol(context: Context, symbol: ts.Symbol | undefined): boolean {
  return (
    symbol !== undefined &&
    (symbol.declarations ?? []).some((declaration) =>
      isOwnDeclaration(context.program, declaration),
    )
  );
}

function isOpenShape(context: Context, type: ts.Type): boolean {
  if (!isObjectType(type)) return false;
  if (isReference(type) && isGenericInstance(type)) return false;
  if (isTargetOfExport(context, type)) return false;
  return isOwnSymbol(context, type.getSymbol()) || isOwnSymbol(context, type.aliasSymbol);
}

function typeArgumentsOf(context: Context, type: ts.Type): readonly ts.Type[] {
  return isReference(type) ? context.checker.getTypeArguments(type) : [];
}

function wrappedTypes(context: Context, type: ts.Type): readonly ts.Type[] {
  const awaited = context.checker.getAwaitedType(type);
  const awaitedTypes = awaited === undefined || awaited === type ? [] : [awaited];
  return [...awaitedTypes, ...typeArgumentsOf(context, type), ...(type.aliasTypeArguments ?? [])];
}

function walkEach(
  context: Context,
  types: readonly ts.Type[],
  path: readonly string[],
  ancestry: ReadonlySet<ts.Type>,
  found: Found,
): void {
  for (const type of types) walkType(context, type, path, ancestry, found);
}

function walkType(
  context: Context,
  type: ts.Type,
  path: readonly string[],
  ancestry: ReadonlySet<ts.Type>,
  found: Found,
): void {
  if (isPlatformDate(context, type)) {
    found.set(path.join('.'), path);
    return;
  }
  if (ancestry.has(type)) return;
  const inner: ReadonlySet<ts.Type> = new Set([...ancestry, type]);
  if (type.isUnionOrIntersection()) {
    walkEach(context, type.types, path, inner, found);
    return;
  }
  walkEach(context, wrappedTypes(context, type), path, inner, found);
  if (isOpenShape(context, type)) walkMembers(context, type, path, inner, found);
}

function walkMembers(
  context: Context,
  type: ts.Type,
  path: readonly string[],
  ancestry: ReadonlySet<ts.Type>,
  found: Found,
): void {
  for (const property of context.checker.getPropertiesOfType(type)) {
    walkProperty(context, property, path, ancestry, found);
  }
  for (const info of context.checker.getIndexInfosOfType(type)) {
    walkIndex(context, info, path, ancestry, found);
  }
}

function walkProperty(
  context: Context,
  property: ts.Symbol,
  path: readonly string[],
  ancestry: ReadonlySet<ts.Type>,
  found: Found,
): void {
  const declaration = property.valueDeclaration ?? property.declarations?.[0];
  if (declaration === undefined) return;
  if (!isOwnDeclaration(context.program, declaration)) return;
  if (!isPublicDeclaration(declaration)) return;
  const name = property.getName();
  const type = context.checker.getTypeOfSymbol(property);
  const signatures = type.getCallSignatures();
  if (signatures.length === 0) {
    walkType(context, type, [...path, name], ancestry, found);
    return;
  }
  for (const signature of signatures) {
    walkCallable(context, signature, name, path, ancestry, found);
  }
}

function walkCallable(
  context: Context,
  signature: ts.Signature,
  name: string,
  path: readonly string[],
  ancestry: ReadonlySet<ts.Type>,
  found: Found,
): void {
  walkType(context, signature.getReturnType(), [...path, `${name}()`], ancestry, found);
  for (const parameter of signature.getParameters()) {
    const parameterType = context.checker.getTypeOfSymbol(parameter);
    const segment = `${name}(${parameter.getName()})`;
    walkType(context, parameterType, [...path, segment], ancestry, found);
  }
}

function walkIndex(
  context: Context,
  info: ts.IndexInfo,
  path: readonly string[],
  ancestry: ReadonlySet<ts.Type>,
  found: Found,
): void {
  const declaration = info.declaration;
  if (declaration === undefined || !isOwnDeclaration(context.program, declaration)) return;
  const [key] = declaration.parameters;
  const keyName = key === undefined ? 'key' : key.name.getText();
  walkType(context, info.type, [...path, `[${keyName}]`], ancestry, found);
}

function pathsIn(context: Context, type: ts.Type): readonly (readonly string[])[] {
  const found: Found = new Map();
  walkType(context, type, [], new Set(), found);
  return [...found.values()];
}

export function datePaths(api: PublicApi, type: ts.Type): readonly (readonly string[])[] {
  return pathsIn(contextOf(api), type);
}

function unresolvedText(position: TypePosition): string | undefined {
  const { written } = position;
  if (written === undefined || (position.type.flags & ts.TypeFlags.Any) === 0) return undefined;
  const text = written.getText();
  return text === 'any' ? undefined : text;
}

function headOf(position: TypePosition): string {
  return position.label === '' ? PROPERTY_HEAD : position.label;
}

function labelOf(position: TypePosition, path: readonly string[]): string {
  const head = position.label;
  if (path.length === 0 && head.startsWith(PARAMETER_HEAD)) {
    return `${head} is typed ${DATE_TYPE_NAME}`;
  }
  const holds = `holds ${DATE_TYPE_NAME}`;
  const tail = path.length === 0 ? holds : `field "${path.join('.')}" ${holds}`;
  return head === '' ? tail : `${head} ${tail}`;
}

function findingOf(position: LocatedPosition, message: string): ApiFinding {
  return {
    rule: NO_DATE_OBJECT_RULE,
    packageName: position.packageName,
    subpath: position.subpath,
    exportName: position.exportName,
    file: position.file,
    line: position.line,
    name: position.name,
    message,
  };
}

function findingsOf(context: Context, position: LocatedPosition): readonly ApiFinding[] {
  const unresolved = unresolvedText(position);
  if (unresolved !== undefined) {
    return [
      findingOf(
        position,
        `${headOf(position)} does not resolve: \`${unresolved}\`, ${UNRESOLVED_TYPE_MESSAGE}`,
      ),
    ];
  }
  return pathsIn(context, position.type).map((path) =>
    findingOf(position, `${labelOf(position, path)}: ${DATE_OBJECT_MESSAGE}`),
  );
}

function check(api: PublicApi): readonly ApiFinding[] {
  const context = contextOf(api);
  return publicTypePositions(api).flatMap((position) => findingsOf(context, position));
}

export const noDateObject: ApiRule = Object.freeze({ id: NO_DATE_OBJECT_RULE, check });
