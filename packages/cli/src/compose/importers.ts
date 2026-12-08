import { posix } from 'node:path';
import {
  ScriptTarget,
  createSourceFile,
  forEachChild,
  isAwaitExpression,
  isCallExpression,
  isClassDeclaration,
  isExportAssignment,
  isExportDeclaration,
  isQualifiedName,
  isTypeReferenceNode,
  isArrowFunction,
  isBlock,
  isFunctionDeclaration,
  isFunctionExpression,
  isMethodDeclaration,
  isPropertyAssignment,
  isIdentifier,
  isImportDeclaration,
  isNamedExports,
  isNamedImports,
  isNamespaceImport,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyDeclaration,
  isPropertyAccessExpression,
  isReturnStatement,
  isSpreadAssignment,
  isStringLiteral,
  isVariableStatement,
  isYieldExpression,
  SyntaxKind,
  transpileModule,
} from 'typescript';
import type {
  ArrowFunction,
  FunctionDeclaration,
  FunctionExpression,
  Block,
  CallExpression,
  ClassDeclaration,
  ClassElement,
  ParameterDeclaration,
  ExportDeclaration,
  ExportSpecifier,
  ImportClause,
  Expression,
  ImportDeclaration,
  NamedImportBindings,
  Node,
  ObjectLiteralExpression,
  PropertyDeclaration,
  SourceFile,
  Statement,
  VariableStatement,
} from 'typescript';
import type { RuleHints } from '@better-effect/lint';

/** Longest chain of local constants followed when looking for the call that built a deps value. */
export const MAX_ALIAS_DEPTH = 8;

/** Callee names whose last argument is a deps value. */
const PROVIDE_CALLEE = 'provide';
/** Callee name whose second argument is a deps value. */
const RUN_CALLEE = 'run';
/** Callee name that reads a memo inside an op body. */
const USE_CALLEE = 'use';
/** Namespace and function names that build a cache. */
const CACHE_NAMESPACE = 'Cache';
const CACHE_MAKE_PREFIX = 'make';
const MEMO_FUNCTION = 'memo';

/** Namespace and members whose arguments are layers merged into one (T-1270). */
const LAYER_NAMESPACE = 'Layer';
const LAYER_MERGE_MEMBERS: ReadonlySet<string> = new Set([
  'mergeAll',
  'merge',
  'provide',
  'provideMerge',
]);
const LAYER_SUCCEED = 'succeed';
const RUNTIME_NAMESPACE = 'ManagedRuntime';
const RUNTIME_MAKE = 'make';

/** Namespace and members of the base classes that make a service class (T-1310). */
const CONTEXT_NAMESPACE = 'Context';
const SERVICE_BASES: ReadonlySet<string> = new Set(['Service', 'Tag', 'Reference']);

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts'] as const;

interface Target {
  readonly file: string;
  readonly name: string;
}

interface Reexport {
  readonly from: string;
  readonly name: string;
}

interface ModuleInfo {
  readonly file: string;
  readonly source: SourceFile;
  /** Names exported by a declaration or a local export list. */
  readonly exported: Set<string>;
  /** Exported names that are cache constructions. */
  readonly caches: Set<string>;
  /** Exported name to the module and name it is re-exported from. */
  readonly reexports: Map<string, Reexport>;
  /** Modules re-exported wholesale. */
  readonly stars: string[];
  /** Local import bindings: identifier to the module and name it imports. */
  readonly imports: Map<string, { readonly from: string; readonly name: string }>;
  /** Namespace import bindings: identifier to module. */
  readonly namespaces: Map<string, string>;
  /** Initialiser of every named variable in the file. */
  readonly variables: Map<string, Expression>;
  /** Service classes of the file to the names of their static layer members; empty when a member is not a static layer. */
  readonly services: Map<string, readonly string[]>;
}

const isParsable = (file: string, text: string): boolean =>
  transpileModule(text, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      target: ScriptTarget.ESNext,
      noResolve: true,
      isolatedModules: true,
    },
  }).diagnostics?.length === 0;

function resolveSpecifier(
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

const unwrap = (node: Expression): Expression =>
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
  if (
    node.kind === SyntaxKind.VariableDeclaration &&
    'name' in node &&
    'initializer' in node &&
    isIdentifier(node.name as Node) &&
    node.initializer !== undefined
  ) {
    const name = (node.name as { text: string }).text;
    if (!into.has(name)) into.set(name, node.initializer as Expression);
  }
  forEachChild(node, (child) => {
    collectVariables(child, into);
  });
}

const hasStaticModifier = (node: Node): boolean =>
  'modifiers' in node && Array.isArray(node.modifiers)
    ? node.modifiers.some((m: Node) => m.kind === SyntaxKind.StaticKeyword)
    : false;

/** True for `Layer.<member>(this, ...)`, the one shape of static member that the class rewrite turns into a constant. */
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

/** True when `base` is `Context.<Service|Tag|Reference>(...)(...)`. */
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

/** Whether a class member is a static property initialised by a `Layer.<member>(this, ...)` call. */
function isStaticLayerMember(member: ClassElement): member is PropertyDeclaration {
  return (
    isPropertyDeclaration(member) &&
    hasStaticModifier(member) &&
    isIdentifier(member.name) &&
    isStaticLayerCall(member.initializer)
  );
}

/** The names of the static layer members of a class; empty when any member is something else. */
function staticLayerNames(declaration: ClassDeclaration): readonly string[] {
  const statics: string[] = [];
  for (const member of declaration.members) {
    if (!isStaticLayerMember(member) || !isIdentifier(member.name)) return [];
    statics.push(member.name.text);
  }
  return statics;
}

/** Records a class that extends `Context.Service|Tag|Reference(...)(...)` with the names of its static layer members. */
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

function readExportedName(info: ModuleInfo, statement: Statement): void {
  if (!hasExportModifier(statement) || !('name' in statement)) return;
  const name = (statement as { name?: Node }).name;
  if (name !== undefined && isIdentifier(name)) info.exported.add(name.text);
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

function readModule(file: string, text: string, sources: ReadonlyMap<string, string>): ModuleInfo {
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

/** Follows re-exports to the module that defines the name; undefined when nothing defines it. */
function definingTarget(
  modules: ReadonlyMap<string, ModuleInfo>,
  file: string,
  name: string,
  seen: ReadonlySet<string> = new Set(),
): Target | undefined {
  const key = `${file}\u0000${name}`;
  const module = modules.get(file);
  if (module === undefined || seen.has(key)) return undefined;
  const next = new Set(seen).add(key);
  const reexport = module.reexports.get(name);
  if (reexport !== undefined) return definingTarget(modules, reexport.from, reexport.name, next);
  if (module.exported.has(name)) return { file, name };
  for (const star of module.stars) {
    const found = definingTarget(modules, star, name, next);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The export an expression names (identifier import or `ns.member`), if any. */
function importedTarget(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  node: Expression,
): Target | undefined {
  const target = unwrap(node);
  if (isIdentifier(target)) {
    const binding = importer.imports.get(target.text);
    return binding === undefined ? undefined : definingTarget(modules, binding.from, binding.name);
  }
  if (isPropertyAccessExpression(target) && isIdentifier(target.expression)) {
    const from = importer.namespaces.get(target.expression.text);
    return from === undefined ? undefined : definingTarget(modules, from, target.name.text);
  }
  return undefined;
}

/** Exports whose call results end up in the deps value `node`. */
function providedTargets(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  node: Expression,
  depth: number,
): readonly Target[] {
  const value = unwrap(node);
  if (isCallExpression(value)) {
    const target = importedTarget(modules, importer, value.expression);
    return target === undefined ? [] : [target];
  }
  if (isObjectLiteralExpression(value)) {
    return value.properties.flatMap((property) =>
      isSpreadAssignment(property)
        ? providedTargets(modules, importer, property.expression, depth)
        : [],
    );
  }
  if (isIdentifier(value) && depth < MAX_ALIAS_DEPTH) {
    const init = importer.variables.get(value.text);
    return init === undefined ? [] : providedTargets(modules, importer, init, depth + 1);
  }
  return [];
}

const calleeName = (call: Expression): string | undefined => {
  const callee = unwrap(call);
  if (isIdentifier(callee)) return callee.text;
  return isPropertyAccessExpression(callee) ? callee.name.text : undefined;
};

type HintSets = { provided: Set<string>; memos: Set<string> };

/** What one scan collects: hints keyed by the exporting module, memo reads keyed by the reading module. */
interface Collected {
  readonly sets: Map<string, HintSets>;
  /** Reading module to the local identifiers bound to imported memo exports that it reads. */
  readonly reads: Map<string, Set<string>>;
}

/** The argument of a `provide(...)` or `run(...)` call that holds a deps value. */
function depsArgument(name: string | undefined, call: CallExpression): Expression | undefined {
  if (name === PROVIDE_CALLEE) return call.arguments.at(-1);
  return name === RUN_CALLEE ? call.arguments[1] : undefined;
}

function scanImporter(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  into: Collected,
): void {
  const add = (target: Target, kind: keyof HintSets): void => {
    const sets = into.sets.get(target.file) ?? {
      provided: new Set<string>(),
      memos: new Set<string>(),
    };
    sets[kind].add(target.name);
    into.sets.set(target.file, sets);
  };
  const addMemo = (read: Expression): void => {
    const target = importedTarget(modules, importer, read);
    if (target === undefined || modules.get(target.file)?.caches.has(target.name) !== true) return;
    add(target, 'memos');
    const local = unwrap(read);
    if (isIdentifier(local)) {
      const names = into.reads.get(importer.file) ?? new Set<string>();
      names.add(local.text);
      into.reads.set(importer.file, names);
    }
  };
  const visitCall = (node: CallExpression): void => {
    const name = calleeName(node.expression);
    const deps = depsArgument(name, node);
    if (deps !== undefined) {
      for (const target of providedTargets(modules, importer, deps, 0)) add(target, 'provided');
    }
    const read = name === USE_CALLEE ? node.arguments[0] : undefined;
    if (read !== undefined) addMemo(read);
  };
  const visit = (node: Node): void => {
    if (isCallExpression(node)) {
      visitCall(node);
    } else if (isYieldExpression(node) && node.asteriskToken !== undefined && node.expression) {
      addMemo(node.expression);
    }
    forEachChild(node, visit);
  };
  visit(importer.source);
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Reads how the importers of each module use its exports; keys of the result are the exporting
 * modules, in path order. A module nobody uses in a hinted way is absent; unparsable files and
 * non-relative or dynamic imports are ignored.
 */
export function scanImporters(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, RuleHints> {
  const { sets } = collect(sources);
  const result = new Map<string, RuleHints>();
  for (const file of [...sets.keys()].toSorted(byText)) {
    const found = sets.get(file);
    if (found === undefined) continue;
    result.set(file, {
      providedDepsExports: [...found.provided].toSorted(byText),
      memoExports: [...found.memos].toSorted(byText),
    });
  }
  return result;
}

/**
 * Reads, per module, the local identifiers bound to imported cache constructions that the module
 * reads with `yield*` or `use(...)` (an import alias gives the alias); keys are the reading modules,
 * in path order, and each list is sorted. A read through a namespace member is not listed.
 */
export function scanMemoReads(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  const { reads } = collect(sources);
  const result = new Map<string, readonly string[]>();
  for (const file of [...reads.keys()].toSorted(byText)) {
    result.set(file, [...(reads.get(file) ?? [])].toSorted(byText));
  }
  return result;
}

function collect(
  sources: ReadonlyMap<string, string>,
): Collected & { readonly modules: ReadonlyMap<string, ModuleInfo> } {
  const files = [...sources.keys()].toSorted(byText);
  const modules = new Map<string, ModuleInfo>();
  for (const file of files) {
    const text = sources.get(file);
    if (text !== undefined && isParsable(file, text)) {
      modules.set(file, readModule(file, text, sources));
    }
  }
  const collected: Collected = { sets: new Map(), reads: new Map() };
  for (const module of modules.values()) scanImporter(modules, module, collected);
  return { ...collected, modules };
}

/** True when `call` is `Layer.<merge>(...)` or `ManagedRuntime.make(...)`: its arguments are layers. */
const isLayerSink = (call: Node): call is CallExpression => {
  if (!isCallExpression(call) || !isPropertyAccessExpression(call.expression)) return false;
  const { expression: owner, name } = call.expression;
  if (!isIdentifier(owner)) return false;
  return owner.text === LAYER_NAMESPACE
    ? LAYER_MERGE_MEMBERS.has(name.text)
    : owner.text === RUNTIME_NAMESPACE && name.text === RUNTIME_MAKE;
};

/** The call that carries the service (`Layer.succeed(Service)(value)` or `Layer.succeed(Service, value)`) and how many arguments it takes. */
function succeedHead(value: CallExpression): {
  readonly call: CallExpression;
  readonly expected: number;
} {
  const callee = value.expression;
  if (isCallExpression(callee) && value.arguments.length === 1)
    return { call: callee, expected: 1 };
  return { call: value, expected: 2 };
}

const isLayerSucceed = (member: Node): boolean =>
  isPropertyAccessExpression(member) &&
  isIdentifier(member.expression) &&
  member.expression.text === LAYER_NAMESPACE &&
  member.name.text === LAYER_SUCCEED;

/** Service identifier of `Layer.succeed(Service)(value)` or `Layer.succeed(Service, value)`, if `node` is one. */
function succeedService(node: Expression): string | undefined {
  const value = unwrap(node);
  if (!isCallExpression(value)) return undefined;
  const { call, expected } = succeedHead(value);
  const service = call.arguments[0];
  if (!isLayerSucceed(call.expression) || call.arguments.length !== expected) return undefined;
  return service !== undefined && isIdentifier(service) ? service.text : undefined;
}

/** Service of the `Layer.succeed` an export returns (function) or holds (constant), the only shape T-1187 makes plain. */
function exportedSucceedService(module: ModuleInfo, name: string): string | undefined {
  const init = module.variables.get(name);
  if (init !== undefined) {
    const value = unwrap(init);
    if (!isArrowFunction(value)) return succeedService(value);
    return isBlock(value.body) ? returnedService(value.body) : succeedService(value.body);
  }
  for (const statement of module.source.statements) {
    if (isFunctionDeclaration(statement) && statement.name?.text === name && statement.body) {
      return returnedService(statement.body);
    }
  }
  return undefined;
}

function returnedService(body: Block): string | undefined {
  for (const statement of body.statements) {
    if (isReturnStatement(statement) && statement.expression !== undefined) {
      return succeedService(statement.expression);
    }
  }
  return undefined;
}

/** `"<local name>:<Service>"` when `arg` names an imported layer factory that another module provides and `Layer.succeed` builds. */
function plainDepsEntry(
  modules: ReadonlyMap<string, ModuleInfo>,
  sets: ReadonlyMap<string, HintSets>,
  importer: ModuleInfo,
  arg: Expression,
): string | undefined {
  const item = unwrap(arg);
  const named = isCallExpression(item) ? item.expression : item;
  if (!isIdentifier(named) || !importer.imports.has(named.text)) return undefined;
  const target = importedTarget(modules, importer, named);
  const defining = target === undefined ? undefined : modules.get(target.file);
  if (target === undefined || defining === undefined) return undefined;
  if (sets.get(target.file)?.provided.has(target.name) !== true) return undefined;
  const service = exportedSucceedService(defining, target.name);
  return service === undefined ? undefined : `${named.text}:${service}`;
}

/**
 * Reads, per module, the imported layer factories that the module merges into `Layer.merge*` or `ManagedRuntime.make`
 * (a call of the local name or the bare name as a direct argument) while another module provides them as deps and they
 * are built by `Layer.succeed`, so T-1187 turns them into plain deps. Entries are `"<local name>:<Service>"`, sorted;
 * keys are the reading modules, in path order.
 */
export function scanPlainDepsImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  const { sets, modules } = collect(sources);
  const result = new Map<string, readonly string[]>();
  for (const importer of modules.values()) {
    const found = new Set<string>();
    const visit = (node: Node): void => {
      if (isLayerSink(node)) {
        for (const arg of node.arguments) {
          const entry = plainDepsEntry(modules, sets, importer, arg);
          if (entry !== undefined) found.add(entry);
        }
      }
      forEachChild(node, visit);
    };
    visit(importer.source);
    if (found.size > 0) result.set(importer.file, [...found].toSorted(byText));
  }
  return new Map([...result.entries()].toSorted(([a], [b]) => byText(a, b)));
}

/** Hints one file gets about the service classes it imports (T-1310), both lists sorted. */
export interface ServiceImportHints {
  /** `"<local>.<member>:<Class>"` for each static layer of an imported service class that the file reads. */
  readonly staticLayerImports: readonly string[];
  /** Local names of the imported service classes. */
  readonly serviceImports: readonly string[];
}

/**
 * Reads, per module, which of its value imports are service classes (a class that extends `Context.Service`, `Context.Tag`
 * or `Context.Reference`, found through re-exports) and which of their static layers (`X.alb`, an initialiser `Layer.*(this, ...)`
 * in a class where every member is such a static) the module reads. Keys are the importing modules, in path order. A class
 * that has a member of another shape lists no static, so the rule leaves its uses alone. Namespace imports, type imports and
 * unparsable files give nothing.
 */
export function scanServiceImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, ServiceImportHints> {
  const { modules } = collect(sources);
  const result = new Map<string, ServiceImportHints>();
  for (const importer of modules.values()) {
    const services = new Map<string, readonly string[]>();
    for (const [local, binding] of importer.imports) {
      const target = definingTarget(modules, binding.from, binding.name);
      const statics =
        target === undefined ? undefined : modules.get(target.file)?.services.get(target.name);
      if (target !== undefined && statics !== undefined) services.set(local, statics);
    }
    if (services.size === 0) continue;
    const found = new Set<string>();
    const visit = (node: Node): void => {
      if (isPropertyAccessExpression(node) && isIdentifier(node.expression)) {
        const local = node.expression.text;
        const target = definingTargetOfImport(modules, importer, local);
        if (target !== undefined && services.get(local)?.includes(node.name.text) === true) {
          found.add(`${local}.${node.name.text}:${target.name}`);
        }
      }
      forEachChild(node, visit);
    };
    visit(importer.source);
    result.set(importer.file, {
      staticLayerImports: [...found].toSorted(byText),
      serviceImports: [...services.keys()].toSorted(byText),
    });
  }
  return new Map([...result.entries()].toSorted(([a], [b]) => byText(a, b)));
}

function definingTargetOfImport(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  local: string,
): Target | undefined {
  const binding = importer.imports.get(local);
  return binding === undefined ? undefined : definingTarget(modules, binding.from, binding.name);
}

/** What the clock-runtime scan finds: factory exports by module and the local names that modules import them as. */
export interface ClockRuntimeHints {
  readonly exports: ReadonlyMap<string, readonly string[]>;
  readonly imports: ReadonlyMap<string, readonly string[]>;
}

/** Names of the parameters of a function-like node. */
function parameterNames(params: readonly ParameterDeclaration[]): ReadonlySet<string> {
  return new Set(params.flatMap((param) => (isIdentifier(param.name) ? [param.name.text] : [])));
}

/** True when `body` holds `ManagedRuntime.make(<identifier in names>)`. */
function buildsRuntimeOver(body: Node, names: ReadonlySet<string>): boolean {
  let found = false;
  const visit = (node: Node): void => {
    if (found) return;
    if (isCallExpression(node) && isRuntimeMake(node)) {
      const arg = node.arguments[0];
      found = arg !== undefined && isIdentifier(arg) && names.has(arg.text);
    }
    forEachChild(node, visit);
  };
  visit(body);
  return found;
}

const isRuntimeMake = (call: CallExpression): boolean =>
  isPropertyAccessExpression(call.expression) &&
  isIdentifier(call.expression.expression) &&
  call.expression.expression.text === RUNTIME_NAMESPACE &&
  call.expression.name.text === RUNTIME_MAKE;

/** Name of an exported function declaration with a body that builds `ManagedRuntime.make(<own parameter>)`. */
function declaredRuntimeFactory(module: ModuleInfo, statement: Statement): string | undefined {
  if (
    !isFunctionDeclaration(statement) ||
    statement.name === undefined ||
    statement.body === undefined
  ) {
    return undefined;
  }
  const name = statement.name.text;
  return module.exported.has(name) &&
    buildsRuntimeOver(statement.body, parameterNames(statement.parameters))
    ? name
    : undefined;
}

/** True when the exported constant `name` is an arrow that builds `ManagedRuntime.make(<own parameter>)`. */
function isArrowRuntimeFactory(module: ModuleInfo, name: string, init: Expression): boolean {
  const value = unwrap(init);
  return (
    module.exported.has(name) &&
    isArrowFunction(value) &&
    buildsRuntimeOver(value.body, parameterNames(value.parameters))
  );
}

/** Exported functions of a module that build `ManagedRuntime.make(<own parameter>)`. */
function runtimeFactories(module: ModuleInfo): ReadonlySet<string> {
  const found = new Set<string>();
  for (const statement of module.source.statements) {
    const name = declaredRuntimeFactory(module, statement);
    if (name !== undefined) found.add(name);
  }
  for (const [name, init] of module.variables) {
    if (isArrowRuntimeFactory(module, name, init)) found.add(name);
  }
  return found;
}

/** Adds `name` to the set kept under `file`, creating the set on first use. */
function addName(found: Map<string, Set<string>>, file: string, name: string): void {
  (found.get(file) ?? found.set(file, new Set()).get(file))?.add(name);
}

/** `found` in path order, each set as a sorted list. */
function sortedByFile(
  found: ReadonlyMap<string, ReadonlySet<string>>,
): ReadonlyMap<string, readonly string[]> {
  return new Map(
    [...found.entries()]
      .toSorted(([a], [b]) => byText(a, b))
      .map(([file, names]) => [file, [...names].toSorted(byText)]),
  );
}

/** Text that marks a module as pinning a clock: a clock layer or a fake clock. */
const CLOCK_MARK = /\b(?:Clock\.Clock|TestClock|fakeClock)\b/u;

/**
 * Reads the runtime factories (an exported function that builds `ManagedRuntime.make` over its own parameter) that a
 * module calls while it also builds a clock (`Clock.Clock`, `TestClock` or `fakeClock`): the factory takes a run options
 * parameter so the clock reaches the run (T-1360). `exports` is keyed by the module that defines the factory and lists
 * its names, `imports` by the calling module and lists the local names it imports them as; both in path order, sorted.
 * Relative imports only; unparsable files give nothing.
 */
export function scanClockRuntimeFactories(sources: ReadonlyMap<string, string>): ClockRuntimeHints {
  const { modules } = collect(sources);
  const factories = new Map<string, ReadonlySet<string>>();
  for (const [file, module] of modules) factories.set(file, runtimeFactories(module));
  const exports = new Map<string, Set<string>>();
  const imports = new Map<string, Set<string>>();
  for (const importer of modules.values()) {
    if (!CLOCK_MARK.test(importer.source.text)) continue;
    for (const [local, binding] of importer.imports) {
      const target = definingTarget(modules, binding.from, binding.name);
      if (target === undefined || factories.get(target.file)?.has(target.name) !== true) continue;
      addName(exports, target.file, target.name);
      addName(imports, importer.file, local);
    }
  }
  return { exports: sortedByFile(exports), imports: sortedByFile(imports) };
}

/** Deepest chain of constants, calls and spreads followed when looking for a factory map. */
const MAX_FACTORY_DEPTH = 4;

/** True when `node` is a function value, the member shape of a factory map. */
const isFunctionValue = (node: Node): boolean =>
  isArrowFunction(node) || isFunctionExpression(node);

/**
 * True when `node` holds a factory map in `module`: an object literal whose members are all functions or spreads of
 * factory maps, a local constant that holds one, or a call of a local arrow function whose body is one (T-1361).
 */
function isFactoryMapExpression(module: ModuleInfo, node: Expression, depth: number): boolean {
  const value = unwrap(node);
  if (depth > MAX_FACTORY_DEPTH) return false;
  if (isObjectLiteralExpression(value)) return isFactoryMapObject(module, value, depth);
  if (isIdentifier(value)) {
    const init = module.variables.get(value.text);
    return init !== undefined && isFactoryMapExpression(module, init, depth + 1);
  }
  return isFactoryMapCall(module, value, depth);
}

/** True when an object literal is a factory map: not empty, every member a function or a spread of a factory map. */
function isFactoryMapObject(
  module: ModuleInfo,
  value: ObjectLiteralExpression,
  depth: number,
): boolean {
  return (
    value.properties.length > 0 &&
    value.properties.every((property) =>
      isSpreadAssignment(property)
        ? isFactoryMapExpression(module, property.expression, depth + 1)
        : isMethodDeclaration(property) ||
          (isPropertyAssignment(property) && isFunctionValue(unwrap(property.initializer))),
    )
  );
}

/** True when `value` calls a local arrow function whose expression body is a factory map. */
function isFactoryMapCall(module: ModuleInfo, value: Expression, depth: number): boolean {
  if (!isCallExpression(value) || !isIdentifier(value.expression)) return false;
  const init = module.variables.get(value.expression.text);
  const fn = init === undefined ? undefined : unwrap(init);
  return fn !== undefined && isArrowFunction(fn) && !isBlock(fn.body)
    ? isFactoryMapExpression(module, fn.body, depth + 1)
    : false;
}

/** True when the import `local` names a factory map, or an arrow returning one, in the module that defines it. */
function importsFactoryMap(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  local: string,
): boolean {
  const target = definingTargetOfImport(modules, importer, local);
  const defining = target === undefined ? undefined : modules.get(target.file);
  const init = defining?.variables.get(target?.name ?? '');
  if (defining === undefined || init === undefined) return false;
  const value = unwrap(init);
  const factory = isArrowFunction(value) && !isBlock(value.body) ? value.body : value;
  return isFactoryMapExpression(defining, factory, 0);
}

/**
 * Per importing module, in path order, the names that `namesOf` finds in it, sorted; a module without one is
 * left out.
 */
function namesByImporter(
  sources: ReadonlyMap<string, string>,
  namesOf: (modules: ReadonlyMap<string, ModuleInfo>, importer: ModuleInfo) => readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const { modules } = collect(sources);
  const result = new Map<string, readonly string[]>();
  for (const importer of modules.values()) {
    const names = namesOf(modules, importer);
    if (names.length > 0) result.set(importer.file, [...names].toSorted(byText));
  }
  return new Map([...result.entries()].toSorted(([a], [b]) => byText(a, b)));
}

/**
 * Reads, per module, the local names of the imports that hold a factory map (a constant of an object of factories) or
 * that are a function returning one, as the exporting module reads now (T-1361). The scan runs on the current text of the
 * files, so a layer that an earlier pass turned into a factory map is seen. Keys are the importing modules, in path order;
 * each list is sorted.
 */
export function scanFactoryMapImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  return namesByImporter(sources, (modules, importer) =>
    [...importer.imports.keys()].filter((local) => importsFactoryMap(modules, importer, local)),
  );
}

/** Name of the function that builds an op (`op(...)(...)`). */
const OP_BUILDER = 'op';

/** Scope of the packages `op` is imported from. */
const BETTER_EFFECT_SCOPE = '@better-effect/';

/** Local names one import declaration binds the core `op` builder to. */
function opNamesOf(statement: Statement): readonly string[] {
  if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) return [];
  const bindings = statement.importClause?.namedBindings;
  if (!statement.moduleSpecifier.text.startsWith(BETTER_EFFECT_SCOPE)) return [];
  if (bindings === undefined || !isNamedImports(bindings)) return [];
  return bindings.elements
    .filter((element) => (element.propertyName ?? element.name).text === OP_BUILDER)
    .map((element) => element.name.text);
}

/** Local names the module imports the core `op` builder under (`op`, or the alias `migrate-imports` writes). */
function opBuilderNames(module: ModuleInfo): ReadonlySet<string> {
  return new Set([OP_BUILDER, ...module.source.statements.flatMap(opNamesOf)]);
}

/** True when `node` is `op(...)(...)`: a call of a call of the core `op` builder. */
function isOpCall(builders: ReadonlySet<string>, node: Expression): boolean {
  const value = unwrap(node);
  if (!isCallExpression(value) || !isCallExpression(value.expression)) return false;
  const builder = value.expression.expression;
  return isIdentifier(builder) && builders.has(builder.text);
}

/** Expressions a function body returns: the expression body of an arrow, else the `return` operands outside nested functions. */
function returnedExpressions(
  fn: ArrowFunction | FunctionExpression | FunctionDeclaration,
): Expression[] {
  if (fn.body === undefined) return [];
  if (!isBlock(fn.body)) return [fn.body];
  const found: Expression[] = [];
  const visit = (node: Node): void => {
    if (isArrowFunction(node) || isFunctionExpression(node) || isFunctionDeclaration(node)) return;
    if (isReturnStatement(node) && node.expression !== undefined) found.push(node.expression);
    forEachChild(node, visit);
  };
  visit(fn.body);
  return found;
}

/** The function an exported name stands for: a function declaration, or a constant arrow or function expression. */
function functionNamed(
  module: ModuleInfo,
  name: string,
): ArrowFunction | FunctionExpression | FunctionDeclaration | undefined {
  for (const statement of module.source.statements) {
    if (isFunctionDeclaration(statement) && statement.name?.text === name) return statement;
  }
  const init = module.variables.get(name);
  const value = init === undefined ? undefined : unwrap(init);
  return value !== undefined && (isArrowFunction(value) || isFunctionExpression(value))
    ? value
    : undefined;
}

/** True when the exported function `name` returns `op(...)(...)` as the module reads now. */
function isOpFunction(module: ModuleInfo, name: string): boolean {
  const fn = functionNamed(module, name);
  const builders = opBuilderNames(module);
  return fn !== undefined && returnedExpressions(fn).some((value) => isOpCall(builders, value));
}

/**
 * Reads, per module, the local names of the imports that are a function returning an op as the exporting module reads
 * now (T-1410): `Effect.runSync(name(...))` in the importer is then an async run. Only a definition that already is
 * `op(...)(...)` counts. An `Effect.gen` / `Effect.fn` that migrate-gen will convert is not listed: migrate-gen turns a
 * provably synchronous one into a plain function, so the later `op(...)` marker is the sound one, and it stays once
 * written. The scan therefore runs on the current text before every pass. Keys are the importing modules in path order;
 * each list is sorted. Relative imports only; unparsable files give nothing.
 */
export function scanOpImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  return namesByImporter(sources, (modules, importer) =>
    [...importer.imports.keys()].filter((local) => {
      const target = definingTargetOfImport(modules, importer, local);
      const defining = target === undefined ? undefined : modules.get(target.file);
      return defining !== undefined && target !== undefined && isOpFunction(defining, target.name);
    }),
  );
}

type FunctionNode = ArrowFunction | FunctionExpression | FunctionDeclaration;

const hasDefaultModifier = (node: Node): boolean =>
  'modifiers' in node && Array.isArray(node.modifiers)
    ? node.modifiers.some((m: Node) => m.kind === SyntaxKind.DefaultKeyword)
    : false;

/** The function the default export of a module stands for: `export default function`, `export default <fn or name>`, `export { x as default }`. */
function defaultFunction(module: ModuleInfo): FunctionNode | undefined {
  for (const statement of module.source.statements) {
    const found = defaultOfStatement(module, statement);
    if (found !== undefined) return found;
  }
  return undefined;
}

function defaultOfStatement(module: ModuleInfo, statement: Statement): FunctionNode | undefined {
  if (isFunctionDeclaration(statement))
    return hasDefaultModifier(statement) ? statement : undefined;
  if (isExportAssignment(statement)) {
    const value = unwrap(statement.expression);
    if (isArrowFunction(value) || isFunctionExpression(value)) return value;
    return isIdentifier(value) ? functionNamed(module, value.text) : undefined;
  }
  return isExportDeclaration(statement) ? defaultOfExportList(module, statement) : undefined;
}

/** `export { x as default }` without a module specifier. */
function defaultOfExportList(
  module: ModuleInfo,
  statement: ExportDeclaration,
): FunctionNode | undefined {
  const clause = statement.exportClause;
  if (clause === undefined || !isNamedExports(clause) || statement.moduleSpecifier !== undefined) {
    return undefined;
  }
  const element = clause.elements.find((candidate) => candidate.name.text === 'default');
  return element === undefined
    ? undefined
    : functionNamed(module, (element.propertyName ?? element.name).text);
}

/** True for a call of an `Effect` member (`Effect.succeed(...)`, `Effect.gen(...)`). */
function isEffectMemberCall(node: Expression): boolean {
  const value = unwrap(node);
  return (
    isCallExpression(value) &&
    isPropertyAccessExpression(value.expression) &&
    isIdentifier(value.expression.expression) &&
    value.expression.expression.text === 'Effect'
  );
}

/**
 * True when the function visibly is a plain function that returns an Effect and no op yet: declared `Effect.Effect<...>`,
 * or without a return type and returning an `Effect.<member>(...)` call. migrate-gen's later passes convert such a
 * function, so a caller that reads it has to wait for it (T-1580). Nothing else counts: an op, an unknown shape or a
 * generator stays unlisted, and its callers keep the old entries.
 */
function isWaitingFunction(fn: FunctionNode): boolean {
  if (fn.asteriskToken !== undefined) return false;
  const type = fn.type;
  if (type !== undefined) {
    return (
      isTypeReferenceNode(type) &&
      isQualifiedName(type.typeName) &&
      type.typeName.right.text === 'Effect'
    );
  }
  return returnedExpressions(fn).some(isEffectMemberCall);
}

/** The value import clauses of a module that read a relative path, with that path. */
function relativeImportClauses(
  importer: ModuleInfo,
): readonly { readonly clause: ImportClause; readonly specifier: string }[] {
  const found: { readonly clause: ImportClause; readonly specifier: string }[] = [];
  for (const statement of importer.source.statements) {
    if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) continue;
    const clause = statement.importClause;
    const specifier = statement.moduleSpecifier.text;
    const isValue = clause !== undefined && clause.phaseModifier !== SyntaxKind.TypeKeyword;
    if (isValue && specifier.startsWith('.')) found.push({ clause, specifier });
  }
  return found;
}

/** The relative imports of a module as local name to the function they stand for, when the scan can see it (else undefined). */
function relativeImportFunctions(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, FunctionNode | undefined> {
  const found = new Map<string, FunctionNode | undefined>();
  const functionOf = (name: string): FunctionNode | undefined => {
    const target = definingTargetOfImport(modules, importer, name);
    const module = target === undefined ? undefined : modules.get(target.file);
    return module === undefined || target === undefined
      ? undefined
      : functionNamed(module, target.name);
  };
  const defaultOf = (specifier: string): FunctionNode | undefined => {
    const from = resolveSpecifier(importer.file, specifier, sources);
    const module = from === undefined ? undefined : modules.get(from);
    return module === undefined ? undefined : defaultFunction(module);
  };
  for (const { clause, specifier } of relativeImportClauses(importer)) {
    if (clause.name !== undefined) found.set(clause.name.text, defaultOf(specifier));
    const bindings = clause.namedBindings;
    const elements = bindings !== undefined && isNamedImports(bindings) ? bindings.elements : [];
    for (const element of elements) {
      if (!element.isTypeOnly) found.set(element.name.text, functionOf(element.name.text));
    }
  }
  return found;
}

/**
 * Reads, per module, the local names of its relative imports that migrate-gen may read as ops: every relative import
 * except one the scan can show to be a plain function returning an Effect (T-1580). A name the scan cannot see (a file
 * outside the listed set, an export that is an op value, an unparsable file) is listed, so its site keeps the usual
 * type query entries and never waits for something that cannot be known. Keys are the importing modules in path order;
 * each list is sorted; a module without relative imports is left out.
 */
export function scanGenOpImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  return namesByImporter(sources, (modules, importer) =>
    [...relativeImportFunctions(modules, importer, sources)]
      .filter(([, fn]) => fn === undefined || !isWaitingFunction(fn))
      .map(([local]) => local),
  );
}
