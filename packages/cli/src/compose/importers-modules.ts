import { posix } from 'node:path';
import {
  ScriptTarget,
  SyntaxKind,
  createSourceFile,
  forEachChild,
  isAwaitExpression,
  isCallExpression,
  isClassDeclaration,
  isExportDeclaration,
  isIdentifier,
  isImportDeclaration,
  isNamedExports,
  isNamedImports,
  isNamespaceImport,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyDeclaration,
  isStringLiteral,
  isVariableDeclaration,
  isVariableStatement,
  transpileModule,
} from 'typescript';
import type {
  ClassDeclaration,
  ClassElement,
  ExportDeclaration,
  ExportSpecifier,
  Expression,
  ImportDeclaration,
  NamedImportBindings,
  Node,
  PropertyDeclaration,
  SourceFile,
  Statement,
  VariableStatement,
} from 'typescript';

export const MAX_ALIAS_DEPTH = 8;

export const PROVIDE_CALLEE = 'provide';
export const RUN_CALLEE = 'run';
export const USE_CALLEE = 'use';
const CACHE_NAMESPACE = 'Cache';
const CACHE_MAKE_PREFIX = 'make';
const MEMO_FUNCTION = 'memo';

export const LAYER_NAMESPACE = 'Layer';
export const LAYER_MERGE_MEMBERS: ReadonlySet<string> = new Set([
  'mergeAll',
  'merge',
  'provide',
  'provideMerge',
]);
export const LAYER_SUCCEED = 'succeed';
export const RUNTIME_NAMESPACE = 'ManagedRuntime';
export const RUNTIME_MAKE = 'make';

const CONTEXT_NAMESPACE = 'Context';
const SERVICE_BASES: ReadonlySet<string> = new Set(['Service', 'Tag', 'Reference']);

const EXTENSIONS = Object.freeze(['.ts', '.tsx', '.mts', '.cts'] as const);

export interface Target {
  readonly file: string;
  readonly name: string;
}

interface Reexport {
  readonly from: string;
  readonly name: string;
}

export interface ModuleInfo {
  readonly file: string;
  readonly source: SourceFile;
  readonly exported: Set<string>;
  readonly caches: Set<string>;
  readonly reexports: Map<string, Reexport>;
  readonly stars: string[];
  readonly imports: Map<string, { readonly from: string; readonly name: string }>;
  readonly namespaces: Map<string, string>;
  readonly variables: Map<string, Expression>;
  readonly services: Map<string, readonly string[]>;
}

export const isParsable = (file: string, text: string): boolean =>
  transpileModule(text, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      target: ScriptTarget.ESNext,
      noResolve: true,
      isolatedModules: true,
    },
  }).diagnostics?.length === 0;

export function resolveSpecifier(
  from: string,
  specifier: string,
  sources: ReadonlyMap<string, string>,
): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const joined = posix.join(posix.dirname(from), specifier);
  const bare = joined.replace(/\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/u, '');
  const candidates = [
    joined,
    ...EXTENSIONS.map((ext) => `${bare}${ext}`),
    ...EXTENSIONS.map((ext) => posix.join(joined, `index${ext}`)),
  ];
  return candidates.find((candidate) => sources.has(candidate));
}

export const unwrap = (node: Expression): Expression =>
  isParenthesizedExpression(node) || isAwaitExpression(node) ? unwrap(node.expression) : node;

const isCacheConstruction = (init: Expression): boolean => {
  const node = unwrap(init);
  if (!isCallExpression(node)) return false;
  const callee = node.expression;
  if (isIdentifier(callee)) return callee.text === MEMO_FUNCTION;
  return (
    isPropertyAccessExpression(callee) &&
    isIdentifier(callee.expression) &&
    callee.expression.text === CACHE_NAMESPACE &&
    callee.name.text.startsWith(CACHE_MAKE_PREFIX)
  );
};

const hasExportModifier = (node: Node): boolean =>
  'modifiers' in node && Array.isArray(node.modifiers)
    ? node.modifiers.some((m: Node) => m.kind === SyntaxKind.ExportKeyword)
    : false;

function collectVariables(node: Node, into: Map<string, Expression>): void {
  if (isVariableDeclaration(node) && isIdentifier(node.name) && node.initializer !== undefined) {
    if (!into.has(node.name.text)) into.set(node.name.text, node.initializer);
  }
  forEachChild(node, (child) => {
    collectVariables(child, into);
  });
}

const hasStaticModifier = (node: Node): boolean =>
  'modifiers' in node && Array.isArray(node.modifiers)
    ? node.modifiers.some((m: Node) => m.kind === SyntaxKind.StaticKeyword)
    : false;

const isStaticLayerCall = (init: Expression | undefined): boolean => {
  if (init === undefined) return false;
  const call = unwrap(init);
  return (
    isCallExpression(call) &&
    isPropertyAccessExpression(call.expression) &&
    isIdentifier(call.expression.expression) &&
    call.expression.expression.text === LAYER_NAMESPACE &&
    call.arguments[0]?.kind === SyntaxKind.ThisKeyword
  );
};

function isServiceBase(base: Expression | undefined): boolean {
  if (base === undefined || !isCallExpression(base)) return false;
  const head = base.expression;
  const constructor = isCallExpression(head) ? head.expression : undefined;
  return (
    constructor !== undefined &&
    isPropertyAccessExpression(constructor) &&
    isIdentifier(constructor.expression) &&
    constructor.expression.text === CONTEXT_NAMESPACE &&
    SERVICE_BASES.has(constructor.name.text)
  );
}

function isStaticLayerMember(member: ClassElement): member is PropertyDeclaration {
  return (
    isPropertyDeclaration(member) &&
    hasStaticModifier(member) &&
    isIdentifier(member.name) &&
    isStaticLayerCall(member.initializer)
  );
}

function staticLayerNames(declaration: ClassDeclaration): readonly string[] {
  const statics: string[] = [];
  for (const member of declaration.members) {
    if (!isStaticLayerMember(member) || !isIdentifier(member.name)) return [];
    statics.push(member.name.text);
  }
  return statics;
}

function readServiceClass(
  declaration: ClassDeclaration,
  into: Map<string, readonly string[]>,
): void {
  const name = declaration.name?.text;
  const base = declaration.heritageClauses?.find(
    (clause) => clause.token === SyntaxKind.ExtendsKeyword,
  )?.types[0]?.expression;
  if (name === undefined || !isServiceBase(base)) return;
  into.set(name, staticLayerNames(declaration));
}

function recordBindings(
  info: ModuleInfo,
  bindings: NamedImportBindings | undefined,
  from: string,
): void {
  if (bindings === undefined) return;
  if (isNamespaceImport(bindings)) {
    info.namespaces.set(bindings.name.text, from);
    return;
  }
  if (!isNamedImports(bindings)) return;
  for (const element of bindings.elements) {
    if (element.isTypeOnly) continue;
    info.imports.set(element.name.text, {
      from,
      name: (element.propertyName ?? element.name).text,
    });
  }
}

function readImport(
  info: ModuleInfo,
  statement: ImportDeclaration,
  specifier: string,
  sources: ReadonlyMap<string, string>,
): void {
  const clause = statement.importClause;
  const from = resolveSpecifier(info.file, specifier, sources);
  if (clause === undefined || clause.phaseModifier === SyntaxKind.TypeKeyword) return;
  if (from !== undefined) recordBindings(info, clause.namedBindings, from);
}

function readNamedExport(
  info: ModuleInfo,
  element: ExportSpecifier,
  from: string | undefined,
  isLocal: boolean,
): void {
  if (element.isTypeOnly) return;
  const exportedName = element.name.text;
  const localName = (element.propertyName ?? element.name).text;
  if (!isLocal) {
    if (from !== undefined) info.reexports.set(exportedName, { from, name: localName });
    return;
  }
  info.exported.add(exportedName);
  const init = info.variables.get(localName);
  if (init !== undefined && isCacheConstruction(init)) info.caches.add(exportedName);
}

function readExport(
  info: ModuleInfo,
  statement: ExportDeclaration,
  sources: ReadonlyMap<string, string>,
): void {
  const specifier = statement.moduleSpecifier;
  const from =
    specifier !== undefined && isStringLiteral(specifier)
      ? resolveSpecifier(info.file, specifier.text, sources)
      : undefined;
  const clause = statement.exportClause;
  if (statement.isTypeOnly) return;
  if (clause === undefined) {
    if (from !== undefined) info.stars.push(from);
    return;
  }
  if (!isNamedExports(clause)) return;
  for (const element of clause.elements)
    readNamedExport(info, element, from, specifier === undefined);
}

function readExportedVariables(info: ModuleInfo, statement: VariableStatement): void {
  for (const declaration of statement.declarationList.declarations) {
    if (!isIdentifier(declaration.name)) continue;
    info.exported.add(declaration.name.text);
    if (declaration.initializer !== undefined && isCacheConstruction(declaration.initializer)) {
      info.caches.add(declaration.name.text);
    }
  }
}

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'kind' in value && typeof value.kind === 'number';

function readExportedName(info: ModuleInfo, statement: Statement): void {
  if (!hasExportModifier(statement) || !('name' in statement)) return;
  const name: unknown = statement.name;
  if (isNode(name) && isIdentifier(name)) info.exported.add(name.text);
}

function readStatement(
  info: ModuleInfo,
  statement: Statement,
  sources: ReadonlyMap<string, string>,
): void {
  if (isClassDeclaration(statement)) readServiceClass(statement, info.services);
  if (isImportDeclaration(statement) && isStringLiteral(statement.moduleSpecifier)) {
    readImport(info, statement, statement.moduleSpecifier.text, sources);
  } else if (isExportDeclaration(statement)) {
    readExport(info, statement, sources);
  } else if (isVariableStatement(statement) && hasExportModifier(statement)) {
    readExportedVariables(info, statement);
  } else {
    readExportedName(info, statement);
  }
}

export function readModule(
  file: string,
  text: string,
  sources: ReadonlyMap<string, string>,
): ModuleInfo {
  const source = createSourceFile(file, text, ScriptTarget.ESNext, true);
  const info: ModuleInfo = {
    file,
    source,
    exported: new Set(),
    caches: new Set(),
    reexports: new Map(),
    stars: [],
    imports: new Map(),
    namespaces: new Map(),
    variables: new Map(),
    services: new Map(),
  };
  collectVariables(source, info.variables);
  for (const statement of source.statements) readStatement(info, statement, sources);
  return info;
}
