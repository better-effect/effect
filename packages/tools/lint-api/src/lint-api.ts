import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ok, settleSync } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import ts from 'typescript';
import { baseCompilerOptions, programOf } from './airlocks/lint-api-typescript.ts';
import { isHidden, isValueExport, relativeFile } from './lint-api-symbols.ts';
import {
  AMBIENT_TYPE_ROOT,
  AMBIENT_TYPES,
  API_RULES,
  failed,
  isRecord,
  METADATA_EXPORT,
  RULE_PREFIX,
  SOURCE_CONDITION,
} from './lint-api-model.ts';
import type {
  ApiCheckError,
  ApiCheckReport,
  ApiEntry,
  ApiFinding,
  ApiRule,
  Json,
  Label,
  PublicApi,
  PublicParameter,
  PublicSignature,
  Reader,
  SignatureKind,
} from './lint-api-model.ts';
import { isExempt, mirroredDeclarations } from './lint-api/mirrors-tag.ts';

export {
  AMBIENT_TYPE_ROOT,
  AMBIENT_TYPES,
  API_RULES,
  ApiCheckError,
  METADATA_EXPORT,
  RULE_PREFIX,
  SOURCE_CONDITION,
} from './lint-api-model.ts';
export type {
  ApiCheckReport,
  ApiEntry,
  ApiFinding,
  ApiRule,
  PublicApi,
  PublicParameter,
  PublicSignature,
  SignatureKind,
} from './lint-api-model.ts';

export type ReusableSources = Map<string, ts.SourceFile>;

export function createReusableSources(): ReusableSources {
  return new Map();
}

const LIBRARY_FOLDER = `${path.sep}node_modules${path.sep}`;

export const INTERNAL_SUBPATH = './internal';

type EntryScope = 'published' | 'all';

const NO_CODE_EXPORTS = Object.freeze({
  published:
    'no published package under packages/ has a code export: the API check has nothing to check',
  all: 'no package under packages/ has a code export: the API check has nothing to check',
} as const);

function hostReusing(options: ts.CompilerOptions, reusable: ReusableSources): ts.CompilerHost {
  const host = ts.createCompilerHost(options);
  const readSource = host.getSourceFile.bind(host);
  host.getSourceFile = (name, languageVersionOrOptions, onError, shouldCreateNewSourceFile) => {
    if (!name.includes(LIBRARY_FOLDER)) {
      return readSource(name, languageVersionOrOptions, onError, shouldCreateNewSourceFile);
    }
    const key = `${name}|${JSON.stringify(languageVersionOrOptions)}`;
    const known = reusable.get(key);
    if (known !== undefined) return known;
    const parsed = readSource(name, languageVersionOrOptions, onError, shouldCreateNewSourceFile);
    if (parsed !== undefined) reusable.set(key, parsed);
    return parsed;
  };
  return host;
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, 'en');
}

function thenBy(first: number, next: () => number): number {
  return first === 0 ? next() : first;
}

function byPosition(left: Pick<ApiFinding, 'file' | 'line'>, right: typeof left): number {
  return thenBy(compareText(left.file, right.file), () => left.line - right.line);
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

function codeEntries(
  root: string,
  folder: string,
  scope: EntryScope,
): Result<readonly ApiEntry[], ApiCheckError> {
  const read = settleSync((): unknown =>
    JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8')),
  );
  if (read.kind !== 'ok') return read;
  const manifest = read.value;
  if (!isRecord(manifest) || (scope === 'published' && manifest['private'] === true)) return ok([]);
  const entries: ApiEntry[] = [];
  const subpaths = Object.entries(shippedMap(manifest))
    .filter(([subpath]) => subpath !== INTERNAL_SUBPATH)
    .filter(([, target]) => !(typeof target === 'string' && METADATA_EXPORT.test(target)))
    .map(([subpath]) => subpath);
  for (const subpath of subpaths) {
    const entry = toEntry(root, folder, manifest, subpath);
    if (entry.kind !== 'ok') return entry;
    entries.push(entry.value);
  }
  return ok(entries);
}

function collectEntries(
  root: string,
  scope: EntryScope,
): Result<readonly ApiEntry[], ApiCheckError> {
  const entries: ApiEntry[] = [];
  for (const folder of packageFolders(root)) {
    const found = codeEntries(root, folder, scope);
    if (found.kind !== 'ok') return found;
    entries.push(...found.value);
  }
  if (entries.length === 0) {
    return failed(NO_CODE_EXPORTS[scope]);
  }
  return ok(entries);
}

export function publicEntries(root: string): Result<readonly ApiEntry[], ApiCheckError> {
  return collectEntries(root, 'published');
}

export function checkedEntries(root: string): Result<readonly ApiEntry[], ApiCheckError> {
  return collectEntries(root, 'all');
}

function compilerOptions(root: string): Result<ts.CompilerOptions, ApiCheckError> {
  const base = baseCompilerOptions(root);
  if (base === undefined) {
    return failed(
      `tsconfig.base.json not found or not valid in ${root}: the API check reads its compilerOptions`,
    );
  }
  return ok({
    ...base,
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

export const returnTypeTextOf = (reader: Reader, signature: ts.Signature): string =>
  reader.checker.typeToString(
    signature.getReturnType(),
    undefined,
    ts.TypeFormatFlags.NoTruncation,
  );

export const guardedParameterOf = (reader: Reader, signature: ts.Signature): string | undefined =>
  reader.checker.getTypePredicateOfSignature(signature)?.parameterName;

interface CauseArm {
  readonly kind: string;
  readonly property: string;
}

const CAUSE_ARMS: readonly CauseArm[] = Object.freeze([
  Object.freeze({ kind: 'failure', property: 'error' }),
  Object.freeze({ kind: 'defect', property: 'defect' }),
  Object.freeze({ kind: 'aborted', property: 'reason' }),
]);

type CauseReturn = 'error' | 'defect' | 'reason' | 'never';

function kindLiteral(checker: ts.TypeChecker, type: ts.Type, at: ts.Node): string | undefined {
  const property = type.getProperty('kind');
  if (property === undefined) return undefined;
  const location = property.valueDeclaration ?? at;
  const kindType = checker.getTypeOfSymbolAtLocation(property, location);
  return kindType.isStringLiteral() ? kindType.value : undefined;
}

function isUnknownArgument(node: ts.TypeNode | undefined): boolean {
  return node?.kind === ts.SyntaxKind.UnknownKeyword;
}

function isNamedUnknown(node: ts.TypeNode | undefined, name: string, count: number): boolean {
  if (node === undefined || !ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName)) {
    return false;
  }
  const args = node.typeArguments ?? [];
  return node.typeName.text === name && args.length === count && args.every(isUnknownArgument);
}

function isPinnedCauseAnnotation(type: ts.TypeNode | undefined): boolean {
  if (type === undefined || !ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) {
    return false;
  }
  const args = type.typeArguments ?? [];
  const [target, omitted] = args;
  return (
    type.typeName.text === 'Exclude' &&
    args.length === 2 &&
    isNamedUnknown(target, 'Result', 2) &&
    isNamedUnknown(omitted, 'Ok', 1)
  );
}

function isNonOkResult(checker: ts.TypeChecker, parameter: ts.ParameterDeclaration): boolean {
  const type = checker.getTypeAtLocation(parameter);
  if (type.isUnion() && type.types.length === CAUSE_ARMS.length) {
    return CAUSE_ARMS.every((arm) =>
      type.types.some(
        (part) =>
          kindLiteral(checker, part, parameter) === arm.kind &&
          part.getProperty(arm.property) !== undefined,
      ),
    );
  }
  const unresolved = (type.flags & (ts.TypeFlags.Never | ts.TypeFlags.Any)) !== 0;
  return unresolved && isPinnedCauseAnnotation(parameter.type);
}

function parameterNameOf(node: ts.ParameterDeclaration): string | undefined {
  return ts.isIdentifier(node.name) ? node.name.text : undefined;
}

function propertyCause(expression: ts.Expression, parameterName: string): CauseReturn | undefined {
  if (
    !ts.isPropertyAccessExpression(expression) ||
    !ts.isIdentifier(expression.expression) ||
    expression.expression.text !== parameterName
  ) {
    return undefined;
  }
  const name = expression.name.text;
  if (name === 'error') return 'error';
  if (name === 'defect') return 'defect';
  if (name === 'reason') return 'reason';
  return undefined;
}

function neverCause(
  expression: ts.Expression,
  parameterName: string,
  checker: ts.TypeChecker,
): CauseReturn | undefined {
  if (
    !ts.isSatisfiesExpression(expression) ||
    !ts.isIdentifier(expression.expression) ||
    expression.expression.text !== parameterName ||
    expression.type.kind !== ts.SyntaxKind.NeverKeyword
  ) {
    return undefined;
  }
  const typed = checker.getTypeFromTypeNode(expression.type);
  return (typed.flags & ts.TypeFlags.Never) === 0 ? undefined : 'never';
}

const CAUSE_BRANCH: Readonly<Record<string, CauseReturn>> = Object.freeze({
  failure: 'error',
  defect: 'defect',
  aborted: 'reason',
});

function kindSwitchOf(body: ts.Block, parameterName: string): ts.SwitchStatement | undefined {
  const [only, extra] = body.statements;
  if (extra !== undefined || only === undefined || !ts.isSwitchStatement(only)) return undefined;
  const { expression } = only;
  if (!ts.isPropertyAccessExpression(expression) || !ts.isIdentifier(expression.expression)) {
    return undefined;
  }
  if (expression.expression.text !== parameterName || expression.name.text !== 'kind') {
    return undefined;
  }
  return only;
}

function soleReturnOf(clause: ts.CaseOrDefaultClause): ts.Expression | undefined {
  const [only, extra] = clause.statements;
  if (extra !== undefined || only === undefined || !ts.isReturnStatement(only)) return undefined;
  return only.expression;
}

function caseCause(clause: ts.CaseClause, parameterName: string): CauseReturn | undefined {
  if (!ts.isStringLiteral(clause.expression)) return undefined;
  const expected = CAUSE_BRANCH[clause.expression.text];
  if (expected === undefined) return undefined;
  const expression = soleReturnOf(clause);
  if (expression === undefined) return undefined;
  return propertyCause(expression, parameterName) === expected ? expected : undefined;
}

function defaultNever(
  clause: ts.DefaultClause,
  parameterName: string,
  checker: ts.TypeChecker,
): boolean {
  const expression = soleReturnOf(clause);
  return expression !== undefined && neverCause(expression, parameterName, checker) === 'never';
}

function declaredBlock(node: ts.Node): ts.Block | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) return node.body;
  return ts.isConstructorDeclaration(node) ? node.body : undefined;
}

function accessorBlock(node: ts.Node): ts.Block | undefined {
  if (ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) return node.body;
  return undefined;
}

function writtenBlock(node: ts.Node): ts.Block | undefined {
  if (ts.isFunctionExpression(node)) return node.body;
  if (ts.isArrowFunction(node) && ts.isBlock(node.body)) return node.body;
  return undefined;
}

function functionBlock(node: ts.Node): ts.Block | undefined {
  return declaredBlock(node) ?? accessorBlock(node) ?? writtenBlock(node);
}

function pinnedCauseSwitch(
  body: ts.Block,
  parameterName: string,
  checker: ts.TypeChecker,
): boolean {
  const switched = kindSwitchOf(body, parameterName);
  if (switched === undefined) return false;
  if (switched.caseBlock.clauses.length !== 4) return false;
  const seen = new Set<CauseReturn>();
  let neverBranch = false;
  for (const clause of switched.caseBlock.clauses) {
    if (ts.isDefaultClause(clause)) {
      neverBranch = defaultNever(clause, parameterName, checker);
      continue;
    }
    const cause = caseCause(clause, parameterName);
    if (cause !== undefined) seen.add(cause);
  }
  return neverBranch && seen.has('error') && seen.has('defect') && seen.has('reason');
}

export const returnsNonOkResultCauseOf = (reader: Reader, signature: ts.Signature): boolean => {
  const [first] = signature.getParameters();
  const declaration = first?.valueDeclaration;
  if (declaration === undefined || !ts.isParameter(declaration)) return false;
  const body = functionBlock(declaration.parent);
  if (body === undefined || !isNonOkResult(reader.checker, declaration)) return false;
  const parameterName = parameterNameOf(declaration);
  if (parameterName === undefined) return false;
  return pinnedCauseSwitch(body, parameterName, reader.checker);
};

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
      returnTypeText: returnTypeTextOf(reader, signature),
      guardedParameter: guardedParameterOf(reader, signature),
      returnsNonOkResultCause: returnsNonOkResultCauseOf(reader, signature),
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

export function readPublicApi(
  root: string,
  entries: readonly ApiEntry[],
  reusable?: ReusableSources,
): Result<PublicApi, ApiCheckError> {
  const options = compilerOptions(root);
  if (options.kind !== 'ok') return options;
  const host = reusable === undefined ? undefined : hostReusing(options.value, reusable);
  const program = programOf(
    entries.map((entry) => entry.file),
    options.value,
    host,
  );
  const collected: PublicSignature[] = [];
  for (const entry of entries) {
    const found = entrySignatures(root, program, entry);
    if (found.kind !== 'ok') return found;
    collected.push(...found.value);
  }
  const signatures = collected.toSorted((left, right) =>
    thenBy(byPosition(left, right), () => compareText(left.name, right.name)),
  );
  return ok({ root, program, entries, signatures });
}

export function checkRepository(
  root: string,
  rules: readonly ApiRule[] = API_RULES,
  reusable?: ReusableSources,
): Result<ApiCheckReport, ApiCheckError> {
  const entries = checkedEntries(root);
  if (entries.kind !== 'ok') return entries;
  const read = readPublicApi(root, entries.value, reusable);
  if (read.kind !== 'ok') return read;
  const api = read.value;
  const mirrored = mirroredDeclarations(api);
  const findings = rules
    .flatMap((rule) => rule.check(api))
    .filter((finding) => !isExempt(finding, mirrored))
    .toSorted((left, right) =>
      thenBy(byPosition(left, right), () => compareText(left.rule, right.rule)),
    );
  return ok({ entries: api.entries, signatures: api.signatures, findings });
}

export function formatFinding(finding: ApiFinding): string {
  const { file, line, rule, name, message } = finding;
  return `${file}:${String(line)}: ${RULE_PREFIX}${rule} ${name}: ${message}`;
}
