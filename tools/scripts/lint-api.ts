// The shared base of the CI API check (G8 §1, `lint:api/<rule>`): a reader of the public call signatures of
// every published package, and a runner that hands them to the registered rules.
// A rule is a module `lint-api/<rule-id>.ts` that takes its types from here with `import type` and exports
// one `ApiRule`. List it in `API_RULES`; the repository case in `tools:test` then fails on its findings.
// A public type whose `@mirrors` doc tag names what it mirrors is exempt from the other rules (PC-107).
// The one program over all packages loads the Node types, so that a Node name is never read as `any`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import { isHidden, isValueExport, relativeFile } from './lint-api-symbols.ts';
import { casing } from './lint-api/casing.ts';
import { isExempt, mirroredDeclarations, mirrorsTag } from './lint-api/mirrors-tag.ts';
import { syncTwinNaming } from './lint-api/sync-twin-naming.ts';

/** The export condition that names the source file behind a shipped export. */
export const SOURCE_CONDITION = '@better-effect/source';

/** Export map targets that are data, not code. */
export const METADATA_EXPORT: RegExp = /\.json$/;

/** What a printed finding puts in front of the rule id. */
export const RULE_PREFIX = 'lint:api/';

/** The type packages the program loads, whatever the checked root lists in its own `types`. */
export const AMBIENT_TYPES: readonly string[] = ['node'];

/** Where they are found: beside the `@types/node` of this module, from any working directory. */
export const AMBIENT_TYPE_ROOT: string = path.dirname(
  path.dirname(createRequire(import.meta.url).resolve('@types/node/package.json')),
);

/** One shipped code export of a published package. */
export interface ApiEntry {
  readonly packageName: string;
  readonly subpath: string;
  /** Absolute path of the source file behind the export. */
  readonly file: string;
}

/** One parameter, as the emitted declaration shows it. */
export interface PublicParameter {
  readonly name: string;
  readonly typeText: string;
  readonly optional: boolean;
  readonly rest: boolean;
}

export type SignatureKind = 'function' | 'method' | 'constructor';

/** One public call signature. */
export interface PublicSignature {
  readonly packageName: string;
  /** The entry the export is reached through, as its key in the export map. */
  readonly subpath: string;
  /** The export name exactly as the entry exports it. */
  readonly exportName: string;
  /** Export name, or `<Type>.<member>`. */
  readonly name: string;
  readonly kind: SignatureKind;
  /** Path of the declaring file, relative to the root, with `/` separators. */
  readonly file: string;
  /** 1-based line of the declaration. */
  readonly line: number;
  readonly parameters: readonly PublicParameter[];
}

/** What every rule reads. */
export interface PublicApi {
  readonly root: string;
  readonly program: ts.Program;
  readonly entries: readonly ApiEntry[];
  readonly signatures: readonly PublicSignature[];
}

/**
 * One broken rule at one declaration. `packageName`, `subpath` and `exportName` identify the public
 * binding the finding is about; `name` is only what is displayed.
 */
export interface ApiFinding {
  readonly rule: string;
  readonly packageName?: string | undefined;
  /** The entry the export is reached through, as its key in the export map. */
  readonly subpath?: string | undefined;
  /** The export name exactly as the entry exports it. */
  readonly exportName?: string | undefined;
  readonly file: string;
  readonly line: number;
  readonly name: string;
  /** What is wrong and how to fix it. */
  readonly message: string;
}

/** One `lint:api` rule. */
export interface ApiRule {
  readonly id: string;
  readonly check: (api: PublicApi) => readonly ApiFinding[];
}

/** The result of one run of the check. */
export interface ApiCheckReport {
  readonly entries: readonly ApiEntry[];
  readonly signatures: readonly PublicSignature[];
  readonly findings: readonly ApiFinding[];
}

/** The rules of a run that names none. */
export const API_RULES: readonly ApiRule[] = [casing, mirrorsTag, syncTwinNaming];

/** The repository cannot be checked; the message says what is missing and where. */
export class ApiCheckError extends Error {
  override readonly name = 'ApiCheckError';
}

type Json = Readonly<Record<string, unknown>>;

/** What the signatures of one entry are read with. */
interface Reader {
  readonly root: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly packageName: string;
  readonly subpath: string;
}

/** Which export a signature belongs to, and the name it is shown under. */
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

/** The export map that is published: `publishConfig.exports` when there is one. */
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

/** How an error names one export of the manifest in `folder`. */
function subjectOf(root: string, folder: string, subpath: string): string {
  return `${relativeFile(root, folder)}/package.json: export "${subpath}"`;
}

function toEntry(root: string, folder: string, manifest: Json, subpath: string): ApiEntry {
  const subject = subjectOf(root, folder, subpath);
  const source = sourceOf(manifest, subpath);
  if (source === undefined) {
    throw new ApiCheckError(
      `${subject} has no ${SOURCE_CONDITION} condition: add one that points at its source file`,
    );
  }
  const file = path.resolve(folder, source);
  if (!existsSync(file)) {
    throw new ApiCheckError(
      `${subject} points at ${relativeFile(root, file)}, which does not exist`,
    );
  }
  const name = manifest['name'];
  return { packageName: typeof name === 'string' ? name : path.basename(folder), subpath, file };
}

function codeEntries(root: string, folder: string): readonly ApiEntry[] {
  const manifest: unknown = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'));
  if (!isRecord(manifest) || manifest['private'] === true) return [];
  return Object.entries(shippedMap(manifest))
    .filter(([, target]) => !(typeof target === 'string' && METADATA_EXPORT.test(target)))
    .map(([subpath]) => toEntry(root, folder, manifest, subpath));
}

/** The shipped code entries of every published package under `<root>/packages`. */
export function publicEntries(root: string): readonly ApiEntry[] {
  const entries = packageFolders(root).flatMap((folder) => codeEntries(root, folder));
  if (entries.length === 0) {
    throw new ApiCheckError(
      'no published package under packages/ has a code export: the API check has nothing to check',
    );
  }
  return entries;
}

function compilerOptions(root: string): ts.CompilerOptions {
  const read = ts.readConfigFile(path.join(root, 'tsconfig.base.json'), (file) =>
    ts.sys.readFile(file),
  );
  const config: unknown = read.config;
  const raw = read.error === undefined && isRecord(config) ? config['compilerOptions'] : undefined;
  const converted = isRecord(raw) ? ts.convertCompilerOptionsFromJson(raw, root) : undefined;
  if (converted === undefined || converted.errors.length > 0) {
    throw new ApiCheckError(
      `tsconfig.base.json not found or not valid in ${root}: the API check reads its compilerOptions`,
    );
  }
  return {
    ...converted.options,
    types: [...AMBIENT_TYPES],
    typeRoots: [AMBIENT_TYPE_ROOT],
    noEmit: true,
    composite: false,
    declaration: false,
    emitDeclarationOnly: false,
  };
}

function hasUndefined(type: ts.Type): boolean {
  const members = type.isUnion() ? type.types : [type];
  return members.some((member) => (member.flags & ts.TypeFlags.Undefined) !== 0);
}

/** The type as the declaration emit writes it: a default that cannot be left out admits `undefined`. */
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

/** Where a signature is reported: where we wrote it, else `fallback`, the declaration of the export. */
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

/** A method written in one of the export's own declarations, or in the type literal of its alias. */
function isOwnMethod(
  node: ts.Declaration,
  owners: ReadonlySet<ts.Node>,
): node is ts.MethodSignature | ts.MethodDeclaration {
  if (!ts.isMethodSignature(node) && !ts.isMethodDeclaration(node)) return false;
  return owners.has(node.parent) && !isHidden(node) && !ts.isPrivateIdentifier(node.name);
}

function isOwnStaticMethod(
  node: ts.Declaration,
  owners: ReadonlySet<ts.Node>,
): node is ts.MethodSignature | ts.MethodDeclaration {
  const isStatic = (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Static) !== 0;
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
    const name = `${exportName}.${ts.getNameOfDeclaration(method)?.getText() ?? member.name}`;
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

/** The compiled source behind an entry; one the compiler cannot load fails the check. */
function sourceFileOf(root: string, program: ts.Program, entry: ApiEntry): ts.SourceFile {
  const source = program.getSourceFile(entry.file);
  if (source !== undefined) return source;
  const packages = path.join(root, 'packages');
  const folder = path.join(packages, ...path.relative(packages, entry.file).split(path.sep, 1));
  throw new ApiCheckError(
    `${subjectOf(root, folder, entry.subpath)} points at ${relativeFile(root, entry.file)}, which the compiler cannot load: point it at a TypeScript source file`,
  );
}

function entrySignatures(
  root: string,
  program: ts.Program,
  entry: ApiEntry,
): readonly PublicSignature[] {
  const checker = program.getTypeChecker();
  const moduleSymbol = checker.getSymbolAtLocation(sourceFileOf(root, program, entry));
  if (moduleSymbol === undefined) return [];
  const { packageName, subpath } = entry;
  const reader: Reader = { root, program, checker, packageName, subpath };
  return checker
    .getExportsOfModule(moduleSymbol)
    .flatMap((exported) => exportSignatures(reader, moduleSymbol, exported));
}

/** One program over the entries and the public signatures they export. */
export function readPublicApi(root: string, entries: readonly ApiEntry[]): PublicApi {
  const program = ts.createProgram(
    entries.map((entry) => entry.file),
    compilerOptions(root),
  );
  const signatures = entries
    .flatMap((entry) => entrySignatures(root, program, entry))
    .toSorted((left, right) => byPosition(left, right) || compareText(left.name, right.name));
  return { root, program, entries, signatures };
}

/** Reads the public API of the repository and runs the rules over it. */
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

/** One finding as a line of output. */
export function formatFinding(finding: ApiFinding): string {
  const { file, line, rule, name, message } = finding;
  return `${file}:${String(line)}: ${RULE_PREFIX}${rule} ${name}: ${message}`;
}
