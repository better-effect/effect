import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { err, NamedError, ok } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import ts from 'typescript';
import { isMethodDeclaration, modifierFlagsOf, nameOfDeclaration } from './airlocks/ts-nodes.ts';
import { valueOrThrow } from './airlocks/unwrap-edge.ts';
import { isHidden, isValueExport, relativeFile } from './lint-api-symbols.ts';
import { callbackSignalLast } from './lint-api/callback-signal-last.ts';
import { casing } from './lint-api/casing.ts';
import { isExempt, mirroredDeclarations, mirrorsTag } from './lint-api/mirrors-tag.ts';
import { signalInOptions } from './lint-api/signal-in-options.ts';
import { syncTwinNaming } from './lint-api/sync-twin-naming.ts';

export const SOURCE_CONDITION = '@better-effect/source';

export const METADATA_EXPORT: RegExp = /\.json$/;

export const RULE_PREFIX = 'lint:api/';

export const AMBIENT_TYPES: readonly string[] = ['node'];

export const AMBIENT_TYPE_ROOT: string = path.dirname(
  path.dirname(createRequire(import.meta.url).resolve('@types/node/package.json')),
);

export interface ApiEntry {
  readonly packageName: string;
  readonly subpath: string;
  readonly file: string;
}

export interface PublicParameter {
  readonly name: string;
  readonly typeText: string;
  readonly optional: boolean;
  readonly rest: boolean;
}

export type SignatureKind = 'function' | 'method' | 'constructor';

export interface PublicSignature {
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
  readonly name: string;
  readonly kind: SignatureKind;
  readonly file: string;
  readonly line: number;
  readonly parameters: readonly PublicParameter[];
  readonly returnTypeText?: string;
  readonly guardedParameter?: string | undefined;
}

export interface PublicApi {
  readonly root: string;
  readonly program: ts.Program;
  readonly entries: readonly ApiEntry[];
  readonly signatures: readonly PublicSignature[];
}

export interface ApiFinding {
  readonly rule: string;
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
  readonly file: string;
  readonly line: number;
  readonly name: string;
  readonly message: string;
}

export interface ApiRule {
  readonly id: string;
  readonly check: (api: PublicApi) => readonly ApiFinding[];
}

export interface ApiCheckReport {
  readonly entries: readonly ApiEntry[];
  readonly signatures: readonly PublicSignature[];
  readonly findings: readonly ApiFinding[];
}

export const API_RULES: readonly ApiRule[] = [
  casing,
  mirrorsTag,
  signalInOptions,
  callbackSignalLast,
  syncTwinNaming,
];

export class ApiCheckError extends NamedError('ApiCheckError')<{ readonly message: string }> {}

const failed = (message: string): Err<ApiCheckError> => err(new ApiCheckError({ message }));

type Json = Readonly<Record<string, unknown>>;

interface Reader {
  readonly root: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly packageName: string;
  readonly subpath: string;
}

interface Label {
  readonly exportName: string;
  readonly name: string;
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, 'en');
}

function byPosition(left: Pick<ApiFinding, 'file' | 'line'>, right: typeof left): number {
  return compareText(left.file, right.file) || left.line - right.line;
}

function packageFolders(root: string): readonly string[] {
  const packages = path.join(root, 'packages');
  if (!existsSync(packages)) return [];
  return readdirSync(packages)
    .toSorted(compareText)
    .map((folder) => path.join(packages, folder))
    .filter((folder) => existsSync(path.join(folder, 'package.json')));
}

function shippedMap(manifest: Json): Json {
  const publish = manifest['publishConfig'];
  const map = (isRecord(publish) ? publish['exports'] : undefined) ?? manifest['exports'];
  return isRecord(map) ? map : {};
}

function sourceOf(manifest: Json, subpath: string): string | undefined {
  const workspace = manifest['exports'];
  const target = isRecord(workspace) ? workspace[subpath] : undefined;
  const source = isRecord(target) ? target[SOURCE_CONDITION] : undefined;
  return typeof source === 'string' ? source : undefined;
}

function subjectOf(root: string, folder: string, subpath: string): string {
  return `${relativeFile(root, folder)}/package.json: export "${subpath}"`;
}

function toEntry(
  root: string,
  folder: string,
  manifest: Json,
  subpath: string,
): Result<ApiEntry, ApiCheckError> {
  const subject = subjectOf(root, folder, subpath);
  const source = sourceOf(manifest, subpath);
  if (source === undefined) {
    return failed(
      `${subject} has no ${SOURCE_CONDITION} condition: add one that points at its source file`,
    );
  }
  const file = path.resolve(folder, source);
  if (!existsSync(file)) {
    return failed(`${subject} points at ${relativeFile(root, file)}, which does not exist`);
  }
  const name = manifest['name'];
  return ok({
    packageName: typeof name === 'string' ? name : path.basename(folder),
    subpath,
    file,
  });
}

function codeEntries(root: string, folder: string): Result<readonly ApiEntry[], ApiCheckError> {
  const manifest: unknown = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'));
  if (!isRecord(manifest) || manifest['private'] === true) return ok([]);
  const entries: ApiEntry[] = [];
  const subpaths = Object.entries(shippedMap(manifest))
    .filter(([, target]) => !(typeof target === 'string' && METADATA_EXPORT.test(target)))
    .map(([subpath]) => subpath);
  for (const subpath of subpaths) {
    const entry = toEntry(root, folder, manifest, subpath);
    if (entry.kind !== 'ok') return entry;
    entries.push(entry.value);
  }
  return ok(entries);
}

function collectEntries(root: string): Result<readonly ApiEntry[], ApiCheckError> {
  const entries: ApiEntry[] = [];
  for (const folder of packageFolders(root)) {
    const found = codeEntries(root, folder);
    if (found.kind !== 'ok') return found;
    entries.push(...found.value);
  }
  if (entries.length === 0) {
    return failed(
      'no published package under packages/ has a code export: the API check has nothing to check',
    );
  }
  return ok(entries);
}

export function publicEntries(root: string): readonly ApiEntry[] {
  return valueOrThrow(collectEntries(root));
}

function compilerOptions(root: string): Result<ts.CompilerOptions, ApiCheckError> {
  const read = ts.readConfigFile(path.join(root, 'tsconfig.base.json'), (file) =>
    ts.sys.readFile(file),
  );
  const config: unknown = read.config;
  const raw = read.error === undefined && isRecord(config) ? config['compilerOptions'] : undefined;
  const converted = isRecord(raw) ? ts.convertCompilerOptionsFromJson(raw, root) : undefined;
  if (converted === undefined || converted.errors.length > 0) {
    return failed(
      `tsconfig.base.json not found or not valid in ${root}: the API check reads its compilerOptions`,
    );
  }
  return ok({
    ...converted.options,
    types: [...AMBIENT_TYPES],
    typeRoots: [AMBIENT_TYPE_ROOT],
    noEmit: true,
    composite: false,
    declaration: false,
    emitDeclarationOnly: false,
  });
}

function hasUndefined(type: ts.Type): boolean {
  const members = type.isUnion() ? type.types : [type];
  return members.some((member) => (member.flags & ts.TypeFlags.Undefined) !== 0);
}

function typeTextOf(
  checker: ts.TypeChecker,
  declaration: ts.ParameterDeclaration,
  optional: boolean,
): string {
  const type = checker.getTypeAtLocation(declaration);
  const written =
    declaration.type?.getText() ??
    checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation);
  if (declaration.initializer === undefined || optional || hasUndefined(type)) return written;
  const node = declaration.type ?? checker.typeToTypeNode(type, undefined, undefined);
  const loose =
    node && (ts.isFunctionOrConstructorTypeNode(node) || ts.isConditionalTypeNode(node));
  return loose === true ? `(${written}) | undefined` : `${written} | undefined`;
}

function toParameter(
  checker: ts.TypeChecker,
  declaration: ts.ParameterDeclaration,
): PublicParameter {
  const optional = checker.isOptionalParameter(declaration);
  return {
    name: declaration.name.getText(),
    typeText: typeTextOf(checker, declaration, optional),
    optional,
    rest: declaration.dotDotDotToken !== undefined,
  };
}

function placeOf(program: ts.Program, signature: ts.Signature, fallback?: ts.Declaration) {
  const source = signature.declaration?.getSourceFile();
  if (source === undefined || program.isSourceFileDefaultLibrary(source)) return fallback;
  return program.isSourceFileFromExternalLibrary(source) ? fallback : signature.declaration;
}

function toSignature(
  reader: Reader,
  label: Label,
  kind: SignatureKind,
  signature: ts.Signature,
  fallback: ts.Declaration | undefined,
): readonly PublicSignature[] {
  const { declaration: written } = signature;
  const declaration = placeOf(reader.program, signature, fallback);
  if (declaration === undefined || (written !== undefined && isHidden(written))) return [];
  const source = declaration.getSourceFile();
  const parameters = signature
    .getParameters()
    .map((parameter) => parameter.valueDeclaration)
    .filter((node) => node !== undefined && ts.isParameter(node))
    .map((node) => toParameter(reader.checker, node));
  return [
    {
      packageName: reader.packageName,
      subpath: reader.subpath,
      ...label,
      kind,
      file: relativeFile(reader.root, source.fileName),
      line: source.getLineAndCharacterOfPosition(declaration.getStart(source)).line + 1,
      parameters,
    },
  ];
}

function signaturesOf(
  reader: Reader,
  label: Label,
  kind: SignatureKind,
  symbol: ts.Symbol,
): readonly PublicSignature[] {
  const { checker } = reader;
  const type = checker.getNonNullableType(checker.getTypeOfSymbol(symbol));
  const wanted = kind === 'constructor' ? ts.SignatureKind.Construct : ts.SignatureKind.Call;
  return checker
    .getSignaturesOfType(type, wanted)
    .flatMap((signature) => toSignature(reader, label, kind, signature, symbol.valueDeclaration));
}

function isOwnMethod(
  node: ts.Declaration,
  owners: ReadonlySet<ts.Node>,
): node is ts.MethodSignature | ts.MethodDeclaration {
  if (!ts.isMethodSignature(node) && !isMethodDeclaration(node)) return false;
  return owners.has(node.parent) && !isHidden(node) && !ts.isPrivateIdentifier(node.name);
}

function isOwnStaticMethod(
  node: ts.Declaration,
  owners: ReadonlySet<ts.Node>,
): node is ts.MethodSignature | ts.MethodDeclaration {
  const isStatic = (modifierFlagsOf(node) & ts.ModifierFlags.Static) !== 0;
  return isStatic && isOwnMethod(node, owners) && !ts.isComputedPropertyName(node.name);
}

function keptMethods(
  reader: Reader,
  exportName: string,
  type: ts.Type,
  keeps: (node: ts.Declaration) => boolean,
): readonly PublicSignature[] {
  return reader.checker.getPropertiesOfType(type).flatMap((member) => {
    const method = member.declarations?.find(keeps);
    if (method === undefined) return [];
    const name = `${exportName}.${nameOfDeclaration(method)?.getText() ?? member.name}`;
    return signaturesOf(reader, { exportName, name }, 'method', member);
  });
}

function methodSignatures(
  reader: Reader,
  typeName: string,
  symbol: ts.Symbol,
  withStatics: boolean,
): readonly PublicSignature[] {
  const owners = new Set<ts.Node>(
    (symbol.declarations ?? []).map((node) => (ts.isTypeAliasDeclaration(node) ? node.type : node)),
  );
  const { checker } = reader;
  const declared = checker.getDeclaredTypeOfSymbol(symbol);
  const instance = keptMethods(reader, typeName, declared, (node) => isOwnMethod(node, owners));
  if (!withStatics) return instance;
  const statics = keptMethods(reader, typeName, checker.getTypeOfSymbol(symbol), (node) =>
    isOwnStaticMethod(node, owners),
  );
  return [...instance, ...statics];
}

function exportSignatures(
  reader: Reader,
  moduleSymbol: ts.Symbol,
  exported: ts.Symbol,
): readonly PublicSignature[] {
  const symbol =
    (exported.flags & ts.SymbolFlags.Alias) === 0
      ? exported
      : reader.checker.getAliasedSymbol(exported);
  const is = (flags: ts.SymbolFlags): boolean => (symbol.flags & flags) !== 0;
  const { name } = exported;
  const { Function: Func, Variable, Class, Interface, TypeAlias } = ts.SymbolFlags;
  const value = isValueExport(reader.checker, moduleSymbol, name);
  return [
    ...(value && is(Func | Variable)
      ? signaturesOf(reader, { exportName: name, name }, 'function', symbol)
      : []),
    ...(value && is(Class)
      ? signaturesOf(
          reader,
          { exportName: name, name: `${name}.constructor` },
          'constructor',
          symbol,
        )
      : []),
    ...(is(Class | Interface | TypeAlias)
      ? methodSignatures(reader, name, symbol, value && is(Class))
      : []),
  ];
}

function sourceFileOf(
  root: string,
  program: ts.Program,
  entry: ApiEntry,
): Result<ts.SourceFile, ApiCheckError> {
  const source = program.getSourceFile(entry.file);
  if (source !== undefined) return ok(source);
  const packages = path.join(root, 'packages');
  const folder = path.join(packages, ...path.relative(packages, entry.file).split(path.sep, 1));
  return failed(
    `${subjectOf(root, folder, entry.subpath)} points at ${relativeFile(root, entry.file)}, which the compiler cannot load: point it at a TypeScript source file`,
  );
}

function entrySignatures(
  root: string,
  program: ts.Program,
  entry: ApiEntry,
): Result<readonly PublicSignature[], ApiCheckError> {
  const checker = program.getTypeChecker();
  const source = sourceFileOf(root, program, entry);
  if (source.kind !== 'ok') return source;
  const moduleSymbol = checker.getSymbolAtLocation(source.value);
  if (moduleSymbol === undefined) return ok([]);
  const { packageName, subpath } = entry;
  const reader: Reader = { root, program, checker, packageName, subpath };
  return ok(
    checker
      .getExportsOfModule(moduleSymbol)
      .flatMap((exported) => exportSignatures(reader, moduleSymbol, exported)),
  );
}

function collectApi(root: string, entries: readonly ApiEntry[]): Result<PublicApi, ApiCheckError> {
  const options = compilerOptions(root);
  if (options.kind !== 'ok') return options;
  const program = ts.createProgram(
    entries.map((entry) => entry.file),
    options.value,
  );
  const collected: PublicSignature[] = [];
  for (const entry of entries) {
    const found = entrySignatures(root, program, entry);
    if (found.kind !== 'ok') return found;
    collected.push(...found.value);
  }
  const signatures = collected.toSorted(
    (left, right) => byPosition(left, right) || compareText(left.name, right.name),
  );
  return ok({ root, program, entries, signatures });
}

export function readPublicApi(root: string, entries: readonly ApiEntry[]): PublicApi {
  return valueOrThrow(collectApi(root, entries));
}

export function checkRepository(
  root: string,
  rules: readonly ApiRule[] = API_RULES,
): ApiCheckReport {
  const api = readPublicApi(root, publicEntries(root));
  const mirrored = mirroredDeclarations(api);
  const findings = rules
    .flatMap((rule) => rule.check(api))
    .filter((finding) => !isExempt(finding, mirrored))
    .toSorted((left, right) => byPosition(left, right) || compareText(left.rule, right.rule));
  return { entries: api.entries, signatures: api.signatures, findings };
}

export function formatFinding(finding: ApiFinding): string {
  const { file, line, rule, name, message } = finding;
  return `${file}:${String(line)}: ${RULE_PREFIX}${rule} ${name}: ${message}`;
}
