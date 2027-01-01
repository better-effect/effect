import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { err, NamedError, panic, settleSync } from '@better-effect/core';
import type { Err } from '@better-effect/core';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { builtinImports } from '@better-effect/tools-io/typescript-source';
import ts from 'typescript';
import type { ApiFinding, ApiRule, PublicApi, SignatureKind } from './lint-api-types.ts';
import { isHidden, publicEntryExports, relativeFile } from './lint-api-symbols.ts';
import type { EntryExport, PublicEntryExport } from './lint-api-symbols.ts';
import { isPublicDeclaration } from './lint-api-members.ts';
import { noBareUnknown } from './lint-api-no-bare-unknown.ts';
import { noEnum } from './lint-api-no-enum.ts';
import { booleanIsPrefix } from './lint-api/boolean-is-prefix.ts';
import { bytesAreUint8Array } from './lint-api/bytes-are-uint8array.ts';
import { callbackSignalLast } from './lint-api/callback-signal-last.ts';
import { casing } from './lint-api/casing.ts';
import { factoryNaming } from './lint-api/factory-naming.ts';
import { mirrorsTag } from './lint-api/mirrors-tag.ts';
import { noDateObject } from './lint-api/no-date-object.ts';
import { noDuplicateConcept } from './lint-api/no-duplicate-concept.ts';
import { booleanDefaultFalse, noNegativeOption } from './lint-api/no-negative-option.ts';
import { signalInOptions } from './lint-api/signal-in-options.ts';
import { syncTwinNaming } from './lint-api/sync-twin-naming.ts';

export const SOURCE_CONDITION = '@better-effect/source';

export const METADATA_EXPORT = /\.json$/;

export const RULE_PREFIX = 'lint:api/';

export const AMBIENT_TYPES: readonly string[] = ['node'];

export const NO_NODE_BUILTINS_IN_ROOT_RULE = 'no-node-builtins-in-root';

export const NODE_BUILTIN_MESSAGE =
  'is a Node builtin that the root entry reaches: move the code that needs it to a subpath entry, so the root entry runs in every runtime (PC-047)';

const ROOT_SUBPATH = '.';

const LIBRARY_TAG = 'scope:lib';

function isLibrary(root: string, file: string): boolean {
  const packages = path.join(root, 'packages');
  const [folder = ''] = path.relative(packages, file).split(path.sep, 1);
  const project = path.join(packages, folder, 'project.json');
  if (!existsSync(project)) return false;
  const read = settleSync((): unknown => JSON.parse(readFileSync(project, 'utf8')));
  if (read.kind !== 'ok') return panic(read.defect);
  const tags = isRecord(read.value) ? read.value['tags'] : undefined;
  return isArray(tags) && tags.includes(LIBRARY_TAG);
}

function rootBuiltins(api: PublicApi): readonly ApiFinding[] {
  return api.entries
    .filter(({ subpath, file }) => subpath === ROOT_SUBPATH && isLibrary(api.root, file))
    .flatMap(({ packageName, subpath, file }) =>
      builtinImports(api.program, file).map((found) => ({
        rule: NO_NODE_BUILTINS_IN_ROOT_RULE,
        packageName,
        subpath,
        exportName: '',
        file: relativeFile(api.root, found.file),
        line: found.line,
        name: found.specifier,
        message: NODE_BUILTIN_MESSAGE,
      })),
    );
}

export const noNodeBuiltinsInRoot: ApiRule = {
  id: NO_NODE_BUILTINS_IN_ROOT_RULE,
  check: rootBuiltins,
};

const NO_POSITIONAL_BOOLEAN = 'no-positional-boolean';
const NO_OPTIONAL_PRIMITIVE = 'no-optional-positional-primitive';
const PLATFORM_ERROR_MESSAGE = 'message';
const PRIMITIVE_FLAGS =
  ts.TypeFlags.StringLike |
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.ESSymbolLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.Null;

interface CallSite {
  readonly name: string;
  readonly signature: ts.Signature;
  readonly kind: SignatureKind;
}

function valueSites(api: PublicApi, exported: EntryExport): readonly CallSite[] {
  const { target, value, name } = exported;
  const checker = api.program.getTypeChecker();
  const sites: CallSite[] = [];
  if (value) {
    const type = checker.getNonNullableType(checker.getTypeOfSymbol(target));
    if ((target.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Variable)) !== 0) {
      for (const signature of type.getCallSignatures()) {
        sites.push({ name, signature, kind: 'function' });
      }
    }
    if ((target.flags & ts.SymbolFlags.Class) !== 0) {
      for (const signature of type.getConstructSignatures()) {
        sites.push({ name: `${name}.constructor`, signature, kind: 'constructor' });
      }
    }
  }
  return sites;
}

function methodSites(
  checker: ts.TypeChecker,
  exported: EntryExport,
  side: 'instance' | 'static',
): readonly CallSite[] {
  const { target, name } = exported;
  const owners = new Set<ts.Node>(
    target.declarations?.map((node) => (ts.isTypeAliasDeclaration(node) ? node.type : node)),
  );
  const type =
    side === 'static' ? checker.getTypeOfSymbol(target) : checker.getDeclaredTypeOfSymbol(target);
  const sites: CallSite[] = [];
  for (const symbol of checker.getPropertiesOfType(type)) {
    const method = symbol.declarations?.find((node) => {
      if (!ts.isMethodDeclaration(node) && !ts.isMethodSignature(node)) return false;
      if (!owners.has(node.parent) || !isPublicDeclaration(node)) return false;
      if (side === 'instance') return true;
      const isStatic = (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Static) !== 0;
      return isStatic && !ts.isComputedPropertyName(node.name);
    });
    if (method === undefined) continue;
    const member = `${name}.${ts.getNameOfDeclaration(method)?.getText() ?? symbol.name}`;
    const callable = checker.getNonNullableType(checker.getTypeOfSymbol(symbol));
    for (const signature of callable.getCallSignatures()) {
      sites.push({ name: member, signature, kind: 'method' });
    }
  }
  return sites;
}

function callSites(api: PublicApi, exported: EntryExport): readonly CallSite[] {
  const { target, value } = exported;
  const { Class, Interface, TypeAlias } = ts.SymbolFlags;
  const sites = valueSites(api, exported);
  if ((target.flags & (Class | Interface | TypeAlias)) === 0) return sites;
  const checker = api.program.getTypeChecker();
  const instance = methodSites(checker, exported, 'instance');
  if (!value || (target.flags & Class) === 0) return [...sites, ...instance];
  return [...sites, ...instance, ...methodSites(checker, exported, 'static')];
}

function isPrimitiveType(type: ts.Type): boolean {
  if (type.isIntersection()) return type.types.some(isPrimitiveType);
  return (type.flags & PRIMITIVE_FLAGS) !== 0;
}

function isBooleanType(type: ts.Type): boolean {
  if (type.isIntersection()) return type.types.some(isBooleanType);
  return (type.flags & ts.TypeFlags.BooleanLike) !== 0;
}

function definedTypes(type: ts.Type): readonly ts.Type[] {
  const arms = type.isUnion() ? type.types : [type];
  return arms.filter((arm) => (arm.flags & ts.TypeFlags.Undefined) === 0);
}

function valueTypes(checker: ts.TypeChecker, type: ts.Type): readonly ts.Type[] {
  return definedTypes(type).flatMap((arm) => {
    if (!arm.isTypeParameter()) return [arm];
    return definedTypes(checker.getBaseConstraintOfType(arm) ?? arm);
  });
}

function isPlatformErrorMessage(
  site: CallSite,
  parameter: ts.ParameterDeclaration,
  types: readonly ts.Type[],
): boolean {
  return (
    site.kind === 'function' &&
    site.signature.getParameters().length === 1 &&
    parameter.name.getText() === PLATFORM_ERROR_MESSAGE &&
    types.length === 1 &&
    types.some((type) => (type.flags & ts.TypeFlags.String) !== 0) &&
    (site.signature.getReturnType().flags & ts.TypeFlags.Never) !== 0
  );
}

function positionalRule(
  checker: ts.TypeChecker,
  site: CallSite,
  symbol: ts.Symbol,
): string | undefined {
  const parameter = symbol.valueDeclaration;
  if (parameter === undefined || !ts.isParameter(parameter)) return undefined;
  if (parameter.dotDotDotToken !== undefined) return undefined;
  const type = checker.getTypeOfSymbol(symbol);
  const types = valueTypes(checker, type);
  if (types.length === 0) return undefined;
  const nonNull = types.filter((arm) => (arm.flags & ts.TypeFlags.Null) === 0);
  if (nonNull.length > 0 && nonNull.every(isBooleanType)) return NO_POSITIONAL_BOOLEAN;
  if (!checker.isOptionalParameter(parameter) || !types.every(isPrimitiveType)) return undefined;
  if (isPlatformErrorMessage(site, parameter, definedTypes(type))) return undefined;
  return NO_OPTIONAL_PRIMITIVE;
}

function positionalMessage(rule: string, parameter: string): string {
  const kind =
    rule === NO_POSITIONAL_BOOLEAN ? 'positional boolean' : 'optional positional primitive';
  return `The ${kind} "${parameter}" hides its meaning at the call site. Move it into the options object as \`options.${parameter}\` (PC-022).`;
}

function localStar(
  program: ts.Program,
  binding: PublicEntryExport,
  site: CallSite,
): ts.Node | undefined {
  const source = program.getSourceFile(binding.entry.file);
  const checker = program.getTypeChecker();
  return source?.statements.find((statement) => {
    if (!ts.isExportDeclaration(statement)) return false;
    if (statement.isTypeOnly && site.kind !== 'method') return false;
    const { exportClause, moduleSpecifier } = statement;
    if (exportClause !== undefined || moduleSpecifier === undefined) return false;
    const symbol = checker.getSymbolAtLocation(moduleSpecifier);
    return (
      symbol !== undefined && checker.getExportsOfModule(symbol).includes(binding.exported.written)
    );
  });
}

function localPlace(
  program: ts.Program,
  binding: PublicEntryExport,
  site: CallSite,
): ts.Node | undefined {
  const { target, written } = binding.exported;
  const candidates = [
    site.signature.declaration,
    target.valueDeclaration,
    written.declarations?.[0],
  ];
  const local = candidates.find((candidate) => {
    if (candidate === undefined) return false;
    const source = candidate.getSourceFile();
    return (
      !program.isSourceFileDefaultLibrary(source) &&
      !program.isSourceFileFromExternalLibrary(source)
    );
  });
  return local ?? localStar(program, binding, site);
}

function siteFindings(
  api: PublicApi,
  binding: PublicEntryExport,
  site: CallSite,
  rule: string,
): readonly ApiFinding[] {
  const { entry, exported } = binding;
  const { declaration } = site.signature;
  if (declaration !== undefined && isHidden(declaration)) return [];
  const node = localPlace(api.program, binding, site);
  if (node === undefined) return [];
  const source = node.getSourceFile();
  const checker = api.program.getTypeChecker();
  return site.signature
    .getParameters()
    .filter((parameter) => positionalRule(checker, site, parameter) === rule)
    .map((parameter) => ({
      rule,
      packageName: entry.packageName,
      subpath: entry.subpath,
      exportName: exported.name,
      file: relativeFile(api.root, source.fileName),
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      name: site.name,
      message: positionalMessage(rule, parameter.name),
    }));
}

function positionalFindings(api: PublicApi, rule: string): readonly ApiFinding[] {
  return publicEntryExports(api.program, api.entries).flatMap((binding) =>
    callSites(api, binding.exported).flatMap((site) => siteFindings(api, binding, site, rule)),
  );
}

const noPositionalBoolean: ApiRule = {
  id: NO_POSITIONAL_BOOLEAN,
  check: (api) => positionalFindings(api, NO_POSITIONAL_BOOLEAN),
};

const noOptionalPositionalPrimitive: ApiRule = {
  id: NO_OPTIONAL_PRIMITIVE,
  check: (api) => positionalFindings(api, NO_OPTIONAL_PRIMITIVE),
};

export const API_RULES: readonly ApiRule[] = [
  casing,
  mirrorsTag,
  signalInOptions,
  callbackSignalLast,
  syncTwinNaming,
  noDateObject,
  factoryNaming,
  bytesAreUint8Array,
  booleanIsPrefix,
  noNegativeOption,
  booleanDefaultFalse,
  noBareUnknown,
  noEnum,
  noDuplicateConcept,
  noPositionalBoolean,
  noOptionalPositionalPrimitive,
  noNodeBuiltinsInRoot,
];

export class ApiCheckError extends NamedError('ApiCheckError')<{ readonly message: string }> {}

export const failed = (message: string): Err<ApiCheckError> => err(new ApiCheckError({ message }));

export type JSON = Readonly<Record<string, unknown>>;

export interface Reader {
  readonly root: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly packageName: string;
  readonly subpath: string;
}

export interface Label {
  readonly exportName: string;
  readonly name: string;
}
